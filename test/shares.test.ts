import { expect, test } from "bun:test";
import { CODE_ALPHABET, generateCode, normalizeCode } from "../src/shares";

test("code alphabet has 32 symbols and no look-alikes", () => {
  expect(CODE_ALPHABET).toHaveLength(32);
  for (const ambiguous of ["0", "O", "1", "I"]) expect(CODE_ALPHABET).not.toContain(ambiguous);
});

test("generated codes use only the alphabet", () => {
  for (let i = 0; i < 1000; i++) expect(generateCode()).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
});

test("byte values map evenly onto the alphabet", () => {
  expect(generateCode(() => new Uint8Array([0, 31, 32, 63, 255, 1]))).toBe("A9A99B");
});

test("normalizeCode accepts what people type and rejects the rest", () => {
  expect(normalizeCode(" k7m-2qx ")).toBe("K7M2QX");
  expect(normalizeCode("K7M2Q")).toBeNull();
  expect(normalizeCode("K7M2QO")).toBeNull();
});
