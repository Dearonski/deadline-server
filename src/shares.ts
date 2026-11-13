export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 6;

export const LIMITS = { title: 200, subject: 100, note: 1000 } as const;

export interface Share {
  code: string;
  title: string;
  subject: string;
  deadlineAt: Date;
  note: string;
  createdAt: Date;
  expiresAt: Date;
}

export interface ShareInput {
  title: string;
  subject: string;
  deadlineAt: Date;
  note: string;
}

export function generateCode(random: (size: number) => Uint8Array = randomBytes): string {
  // The alphabet has exactly 32 symbols, so masking 5 bits keeps every symbol equally likely.
  return Array.from(random(CODE_LENGTH), (byte) => CODE_ALPHABET[byte & 31]).join("");
}

function randomBytes(size: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(size));
}

export function normalizeCode(raw: string): string | null {
  const code = raw.replace(/[\s-]/g, "").toUpperCase();
  if (code.length !== CODE_LENGTH) return null;
  return [...code].every((char) => CODE_ALPHABET.includes(char)) ? code : null;
}

export type Validation = { ok: true; value: ShareInput } | { ok: false; message: string };

const MIN_DEADLINE = Date.UTC(2000, 0, 1);
const MAX_DEADLINE = Date.UTC(2100, 0, 1);
const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;

export function validateShareInput(body: unknown): Validation {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, message: "Body must be a JSON object" };
  }
  const { title, subject, deadlineAt, note = "" } = body as Record<string, unknown>;

  const text = (name: keyof typeof LIMITS, value: unknown, required: boolean): string | Validation => {
    if (typeof value !== "string") return { ok: false, message: `${name} must be a string` };
    const trimmed = value.trim();
    if (required && trimmed.length === 0) return { ok: false, message: `${name} must not be empty` };
    if (trimmed.length > LIMITS[name]) {
      return { ok: false, message: `${name} must be at most ${LIMITS[name]} characters` };
    }
    return trimmed;
  };

  const checkedTitle = text("title", title, true);
  if (typeof checkedTitle !== "string") return checkedTitle;
  const checkedSubject = text("subject", subject, true);
  if (typeof checkedSubject !== "string") return checkedSubject;
  const checkedNote = text("note", note, false);
  if (typeof checkedNote !== "string") return checkedNote;

  if (typeof deadlineAt !== "string" || !ISO_WITH_ZONE.test(deadlineAt)) {
    return { ok: false, message: "deadlineAt must be an ISO 8601 date-time with a time zone" };
  }
  const deadline = new Date(deadlineAt);
  const time = deadline.getTime();
  if (Number.isNaN(time) || time < MIN_DEADLINE || time >= MAX_DEADLINE) {
    return { ok: false, message: "deadlineAt is out of range" };
  }

  return {
    ok: true,
    value: { title: checkedTitle, subject: checkedSubject, deadlineAt: deadline, note: checkedNote },
  };
}

export function toJson(share: Share) {
  return {
    code: share.code,
    title: share.title,
    subject: share.subject,
    deadlineAt: share.deadlineAt.toISOString(),
    note: share.note,
    expiresAt: share.expiresAt.toISOString(),
  };
}
