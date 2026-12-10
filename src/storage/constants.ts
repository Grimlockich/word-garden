// Single source of persistence constants. Gameplay numbers live in ../rules;
// these are format/transport constants only and are not duplicated in UI.
export const SAVE_FORMAT_VERSION = 1;
export const LEVEL_FORMAT_VERSION = 1;
export const GENERATOR_ALGORITHM_VERSION = 1;

// One key, one JSON document (contracts §9).
export const STORAGE_KEY = 'word-garden.save.v1';

// Canonical non-negative decimal integer (contracts §9): no sign, no leading
// zeros, no whitespace/exponent. BigInt is persisted only through this form.
export const DECIMAL_RE = /^(0|[1-9][0-9]*)$/;

// seed is a decimal uint64 (contracts §8).
export const UINT64_MAX = (1n << 64n) - 1n;
export const UINT64_MAX_DIGITS = UINT64_MAX.toString().length;

// Protective input-size limit for an UNTRUSTED save document, checked before
// JSON.parse. This is a transport guard, NOT a gameplay cap: bigint resources /
// levelNumber / rngCursor have no numeric ceiling (AGENTS forbids a hidden
// limit). A save larger than this is refused honestly with reason 'schema';
// infinite-size persistence is not promised. Measured in UTF-16 code units.
export const MAX_RAW_LENGTH = 1024 * 1024; // 1 MiB

// Upper bound for non-resource metadata strings (ids, letters, dictionary
// version, cell keys, history hashes, savedAt). Resource decimals are exempt.
export const MAX_METADATA_LENGTH = 256;

/** Parse a canonical decimal string into a bigint, or null if not canonical. */
export function parseDecimal(value: unknown): bigint | null {
  if (typeof value !== 'string' || !DECIMAL_RE.test(value)) return null;
  try {
    return BigInt(value);
  } catch {
    return null;
  }
}

/** Canonical decimal string for a non-negative bigint. */
export function toDecimal(value: bigint): string {
  return value.toString();
}
