import { generateCode, normalizeCode, toJson, validateShareInput, type Share } from "./shares";
import type { ShareStore } from "./store";

export interface AppOptions {
  store: ShareStore;
  shareTtlMs: number;
  now?: () => Date;
  newCode?: () => string;
}

const MAX_BODY_BYTES = 8 * 1024;
const CODE_ATTEMPTS = 5;

const error = (status: number, code: string, message: string) =>
  Response.json({ error: code, message }, { status });

export function createApp({ store, shareTtlMs, now = () => new Date(), newCode = generateCode }: AppOptions) {
  async function createShare(req: Request): Promise<Response> {
    if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
      return error(415, "unsupported_media_type", "Send the body as application/json");
    }
    const raw = await req.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
      return error(413, "payload_too_large", `Body must be at most ${MAX_BODY_BYTES} bytes`);
    }
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return error(400, "invalid_json", "Body is not valid JSON");
    }
    const validation = validateShareInput(body);
    if (!validation.ok) return error(400, "invalid_share", validation.message);

    const createdAt = now();
    for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
      const share: Share = {
        ...validation.value,
        code: newCode(),
        createdAt,
        expiresAt: new Date(createdAt.getTime() + shareTtlMs),
      };
      if (await store.insertIfCodeFree(share)) return Response.json(toJson(share), { status: 201 });
    }
    return error(503, "code_space_busy", "Could not allocate a free code, try again");
  }

  async function getShare(rawCode: string): Promise<Response> {
    const code = normalizeCode(decodeURIComponent(rawCode));
    if (!code) return error(400, "invalid_code", "Code must be 6 characters from the share alphabet");
    const share = await store.find(code);
    if (!share) return error(404, "not_found", "No share with this code");
    if (share.expiresAt <= now()) return error(410, "expired", "This code has expired");
    return Response.json(toJson(share));
  }

  async function health(): Promise<Response> {
    try {
      await store.ping();
      return Response.json({ status: "ok" });
    } catch {
      return error(503, "database_unavailable", "Database is not reachable");
    }
  }

  return {
    routes: {
      "/health": { GET: health },
      "/api/v1/shares": { POST: createShare },
      "/api/v1/shares/:code": { GET: (req: Bun.BunRequest<"/api/v1/shares/:code">) => getShare(req.params.code) },
    },
    fetch: () => error(404, "not_found", "Unknown route"),
    error: (cause: Error) => {
      console.error(cause);
      return error(500, "internal_error", "Unexpected server error");
    },
  };
}
