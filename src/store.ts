import { SQL } from "bun";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { Share } from "./shares";

export interface ShareStore {
  insertIfCodeFree(share: Share): Promise<boolean>;
  find(code: string): Promise<Share | null>;
  deleteExpiredBefore(moment: Date): Promise<number>;
  ping(): Promise<void>;
  close(): Promise<void>;
}

export class MemoryStore implements ShareStore {
  private readonly shares = new Map<string, Share>();

  async insertIfCodeFree(share: Share) {
    if (this.shares.has(share.code)) return false;
    this.shares.set(share.code, share);
    return true;
  }

  async find(code: string) {
    return this.shares.get(code) ?? null;
  }

  async deleteExpiredBefore(moment: Date) {
    let deleted = 0;
    for (const [code, share] of this.shares) {
      if (share.expiresAt < moment) {
        this.shares.delete(code);
        deleted++;
      }
    }
    return deleted;
  }

  async ping() {}

  async close() {}
}

const UNIQUE_VIOLATION = "23505";

interface ShareRow {
  code: string;
  title: string;
  subject: string;
  deadline_at: Date;
  note: string;
  created_at: Date;
  expires_at: Date;
}

export class PostgresStore implements ShareStore {
  constructor(private readonly sql: SQL) {}

  static async connect(url: string, migrationsDir: string): Promise<PostgresStore> {
    const store = new PostgresStore(new SQL(url));
    await store.migrate(migrationsDir);
    return store;
  }

  async migrate(migrationsDir: string) {
    await this.sql`CREATE TABLE IF NOT EXISTS schema_migrations (
      version    TEXT        PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
    const applied = new Set(
      (await this.sql`SELECT version FROM schema_migrations`).map((row: { version: string }) => row.version),
    );
    const files = (await readdir(migrationsDir)).filter((name) => name.endsWith(".sql")).sort();
    for (const file of files) {
      if (applied.has(file)) continue;
      const script = await Bun.file(join(migrationsDir, file)).text();
      await this.sql.begin(async (tx) => {
        await tx.unsafe(script);
        await tx`INSERT INTO schema_migrations (version) VALUES (${file})`;
      });
      console.log(`Applied migration ${file}`);
    }
  }

  async insertIfCodeFree(share: Share) {
    try {
      await this.sql`
        INSERT INTO shares (code, title, subject, deadline_at, note, created_at, expires_at)
        VALUES (${share.code}, ${share.title}, ${share.subject}, ${share.deadlineAt},
                ${share.note}, ${share.createdAt}, ${share.expiresAt})`;
      return true;
    } catch (error) {
      if (error instanceof SQL.PostgresError && error.errno === UNIQUE_VIOLATION) return false;
      throw error;
    }
  }

  async find(code: string) {
    const [row] = (await this.sql`SELECT * FROM shares WHERE code = ${code}`) as ShareRow[];
    if (!row) return null;
    return {
      code: row.code,
      title: row.title,
      subject: row.subject,
      deadlineAt: new Date(row.deadline_at),
      note: row.note,
      createdAt: new Date(row.created_at),
      expiresAt: new Date(row.expires_at),
    };
  }

  async deleteExpiredBefore(moment: Date) {
    const deleted = await this.sql`DELETE FROM shares WHERE expires_at < ${moment} RETURNING code`;
    return deleted.length;
  }

  async ping() {
    await this.sql`SELECT 1`;
  }

  async close() {
    await this.sql.close({ timeout: 5 });
  }
}
