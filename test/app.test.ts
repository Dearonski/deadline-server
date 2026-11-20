import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createApp } from "../src/app";
import { MemoryStore } from "../src/store";

const DAY_MS = 24 * 60 * 60 * 1000;

let clock: Date;
let codes: string[];
let server: ReturnType<typeof Bun.serve>;

const json = async (res: Response) => (await res.json()) as Record<string, unknown>;

const url = (path: string) => new URL(path, server.url);

function post(body: unknown, contentType = "application/json") {
  return fetch(url("/api/v1/shares"), {
    method: "POST",
    headers: { "content-type": contentType },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const validShare = {
  title: "Лабораторная работа № 4",
  subject: "Базы данных",
  deadlineAt: "2026-12-20T20:59:00Z",
  note: "Отчёт в СДО",
};

beforeEach(() => {
  clock = new Date("2026-12-16T12:00:00Z");
  codes = ["K7M2QX", "K7M2QX", "P4WN8R"];
  server = Bun.serve({
    port: 0,
    ...createApp({
      store: new MemoryStore(),
      shareTtlMs: 7 * DAY_MS,
      now: () => clock,
      newCode: () => codes.shift() ?? "ZZZZZZ",
    }),
  });
});

afterEach(async () => {
  await server.stop(true);
});

describe("POST /api/v1/shares", () => {
  test("creates a share with a code that expires in seven days", async () => {
    const res = await post(validShare);
    expect(res.status).toBe(201);
    expect(await json(res)).toEqual({
      code: "K7M2QX",
      ...validShare,
      deadlineAt: "2026-12-20T20:59:00.000Z",
      expiresAt: "2026-12-23T12:00:00.000Z",
    });
  });

  test("retries with a new code when the generated one is taken", async () => {
    await post(validShare);
    const res = await post(validShare);
    expect(res.status).toBe(201);
    expect((await json(res)).code).toBe("P4WN8R");
  });

  test("trims text and defaults the note to empty", async () => {
    const res = await post({ title: "  Эссе  ", subject: " Английский ", deadlineAt: "2026-12-20T10:00:00+03:00" });
    const body = await json(res);
    expect(body.title).toBe("Эссе");
    expect(body.subject).toBe("Английский");
    expect(body.note).toBe("");
    expect(body.deadlineAt).toBe("2026-12-20T07:00:00.000Z");
  });

  test.each([
    [{ ...validShare, title: "   " }, "title must not be empty"],
    [{ ...validShare, subject: 42 }, "subject must be a string"],
    [{ ...validShare, title: "x".repeat(201) }, "title must be at most 200 characters"],
    [{ ...validShare, deadlineAt: "2026-12-20 20:59" }, "deadlineAt must be an ISO 8601 date-time with a time zone"],
    [{ ...validShare, deadlineAt: "2026-12-20T20:59:00" }, "deadlineAt must be an ISO 8601 date-time with a time zone"],
    [{ ...validShare, deadlineAt: "2200-01-01T00:00:00Z" }, "deadlineAt is out of range"],
    [[validShare], "Body must be a JSON object"],
  ])("rejects invalid input %#", async (body, message) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(await json(res)).toEqual({ error: "invalid_share", message });
  });

  test("rejects malformed JSON, wrong content type and oversized bodies", async () => {
    expect((await post("{not json")).status).toBe(400);
    expect((await post(validShare, "text/plain")).status).toBe(415);
    expect((await post({ ...validShare, note: "я".repeat(5000) })).status).toBe(413);
  });
});

describe("GET /api/v1/shares/:code", () => {
  test("returns a share by code, ignoring case, spaces and dashes", async () => {
    await post(validShare);
    const res = await fetch(url("/api/v1/shares/k7m-2qx"));
    expect(res.status).toBe(200);
    expect((await json(res)).title).toBe(validShare.title);
  });

  test("answers 404 for an unknown code and 400 for a malformed one", async () => {
    expect((await fetch(url("/api/v1/shares/AAAAAA"))).status).toBe(404);
    const malformed = await fetch(url("/api/v1/shares/O0I1AA"));
    expect(malformed.status).toBe(400);
    expect((await json(malformed)).error).toBe("invalid_code");
  });

  test("answers 410 once the code has expired", async () => {
    await post(validShare);
    clock = new Date(clock.getTime() + 7 * DAY_MS);
    const res = await fetch(url("/api/v1/shares/K7M2QX"));
    expect(res.status).toBe(410);
    expect((await json(res)).error).toBe("expired");
  });
});

test("health reports ok and unknown routes answer JSON 404", async () => {
  expect(await json(await fetch(url("/health")))).toEqual({ status: "ok" });
  const res = await fetch(url("/nope"));
  expect(res.status).toBe(404);
  expect((await json(res)).error).toBe("not_found");
});
