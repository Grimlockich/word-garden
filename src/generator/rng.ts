// Детерминированный ГПСЧ (splitmix64) на BigInt.
// Чистый: без Math.random, времени, DOM, storage. Одинаковые (seed, cursor) -> одинаковый поток.
const MASK64 = (1n << 64n) - 1n;
const GOLDEN = 0x9e3779b97f4a7c15n;
const MUL1 = 0xbf58476d1ce4e5b9n;
const MUL2 = 0x94d049bb133111ebn;

export interface Rng {
  nextU64(): bigint;
  nextFloat(): number; // [0, 1)
  nextInt(bound: number): number; // 0..bound-1; bound<=0 -> 0
  pick<T>(arr: readonly T[]): T; // arr должен быть непустым
  shuffle<T>(arr: readonly T[]): T[]; // копия, Fisher-Yates
}

// seed по контракту — десятичная uint64 строка. Защита от нештатных значений:
// невалидный seed сворачивается FNV-1a-64 (детерминированно, тотально).
export function seedToU64(seed: string): bigint {
  if (/^(0|[1-9][0-9]*)$/.test(seed)) {
    const v = BigInt(seed);
    if (v <= MASK64) return v;
  }
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < seed.length; i++) {
    h ^= BigInt(seed.charCodeAt(i) & 0xffff);
    h = (h * 0x100000001b3n) & MASK64;
  }
  return h;
}

export function makeRng(seedU64: bigint, cursor: bigint): Rng {
  let state = (seedU64 + (cursor & MASK64) * GOLDEN) & MASK64;
  function nextU64(): bigint {
    state = (state + GOLDEN) & MASK64;
    let z = state;
    z = ((z ^ (z >> 30n)) * MUL1) & MASK64;
    z = ((z ^ (z >> 27n)) * MUL2) & MASK64;
    return (z ^ (z >> 31n)) & MASK64;
  }
  function nextFloat(): number {
    return Number(nextU64() >> 11n) / 9007199254740992; // 2^53
  }
  function nextInt(bound: number): number {
    if (!Number.isInteger(bound) || bound <= 0) return 0;
    return Number(nextU64() % BigInt(bound));
  }
  function pick<T>(arr: readonly T[]): T {
    return arr[nextInt(arr.length)];
  }
  function shuffle<T>(arr: readonly T[]): T[] {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = nextInt(i + 1);
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  return { nextU64, nextFloat, nextInt, pick, shuffle };
}
