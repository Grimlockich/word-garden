import type { Level } from '../contracts';

// Канонический JSON: без пробелов, ключи объектов рекурсивно отсортированы.
// Массивы сохраняют порядок. undefined -> null. bigint -> строка (защита).
export function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  const t = typeof value;
  if (t === 'bigint') return JSON.stringify((value as bigint).toString());
  if (t !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(obj[k])).join(',') + '}';
}

// Собственная UTF-8 кодировка (без TextEncoder/DOM-зависимостей), включая суррогатные пары.
function utf8Bytes(s: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const cp = s.codePointAt(i) as number;
    if (cp > 0xffff) i++;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return bytes;
}

// FNV-1a 32 бит -> hex, 8 символов. Math.imul — чистая арифметика (не Math.random).
export function fnv1a32(bytes: readonly number[]): string {
  let h = 0x811c9dc5;
  for (const b of bytes) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

// contentHash = FNV-1a-32 от canonicalJson({grid, tiles, words}).
// provenance/levelId/formatVersion НЕ входят — повторная маркировка не меняет хеш.
export function contentHash(level: Level): string {
  const payload = canonicalJson({ grid: level.grid, tiles: level.tiles, words: level.words });
  return fnv1a32(utf8Bytes(payload));
}
