import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { SQL } from "bun";
import { join } from "node:path";
import { PostgresStore } from "../src/store";
import type { Share } from "../src/shares";

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)("PostgresStore (needs TEST_DATABASE_URL)", () => {
  const migrations = join(import.meta.dir, "..", "migrations");
  let admin: SQL;
  let store: PostgresStore;

  const share = (code: string, expiresAt: string): Share => ({
    code,
    title: "Практическая работа № 2",
    subject: "Моделирование систем",
    deadlineAt: new Date("2026-12-17T09:00:00Z"),
    note: "",
    createdAt: new Date("2026-12-16T12:00:00Z"),
    expiresAt: new Date(expiresAt),
  });

  beforeAll(async () => {
    admin = new SQL(databaseUrl!);
    await admin`DROP TABLE IF EXISTS shares, schema_migrations`;
    store = await PostgresStore.connect(databaseUrl!, migrations);
  });

  afterAll(async () => {
    await store.close();
    await admin.close();
  });

  test("migrations are applied once", async () => {
    await store.migrate(migrations);
    const rows = await admin`SELECT version FROM schema_migrations`;
    expect(rows.map((row: { version: string }) => row.version)).toEqual(["001_create_shares.sql"]);
  });

  test("stores and reads a share, refusing a duplicate code", async () => {
    expect(await store.insertIfCodeFree(share("K7M2QX", "2026-12-23T12:00:00Z"))).toBe(true);
    expect(await store.insertIfCodeFree(share("K7M2QX", "2026-12-23T12:00:00Z"))).toBe(false);
    expect(await store.find("K7M2QX")).toEqual(share("K7M2QX", "2026-12-23T12:00:00Z"));
    expect(await store.find("AAAAAA")).toBeNull();
  });

  test("deletes only shares that expired before the given moment", async () => {
    await store.insertIfCodeFree(share("P4WN8R", "2026-11-01T00:00:00Z"));
    expect(await store.deleteExpiredBefore(new Date("2026-12-01T00:00:00Z"))).toBe(1);
    expect(await store.find("P4WN8R")).toBeNull();
    expect(await store.find("K7M2QX")).not.toBeNull();
  });
});
