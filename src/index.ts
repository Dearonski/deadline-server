import { join } from "node:path";
import { createApp } from "./app";
import { PostgresStore } from "./store";

const DAY_MS = 24 * 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
// Expired codes stay a while so the app can say "expired" instead of "not found".
const KEEP_EXPIRED_MS = 30 * DAY_MS;

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Environment variable ${name} is required`);
  return value;
}

const port = Number(process.env.PORT ?? 3000);
const shareTtlDays = Number(process.env.SHARE_TTL_DAYS ?? 7);
if (!Number.isFinite(shareTtlDays) || shareTtlDays <= 0) throw new Error("SHARE_TTL_DAYS must be a positive number");

const store = await PostgresStore.connect(requireEnv("DATABASE_URL"), join(import.meta.dir, "..", "migrations"));
const server = Bun.serve({ port, ...createApp({ store, shareTtlMs: shareTtlDays * DAY_MS }) });

const cleanup = setInterval(async () => {
  try {
    const deleted = await store.deleteExpiredBefore(new Date(Date.now() - KEEP_EXPIRED_MS));
    if (deleted > 0) console.log(`Removed ${deleted} expired shares`);
  } catch (cause) {
    console.error("Cleanup failed", cause);
  }
}, CLEANUP_INTERVAL_MS);

console.log(`Deadline share server listening on ${server.url}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    clearInterval(cleanup);
    await server.stop();
    await store.close();
    process.exit(0);
  });
}
