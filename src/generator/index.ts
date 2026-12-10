import type { Dictionary, GeneratorState, Level, LetterTile, Rules, TargetWord } from '../contracts';
import { normalizeWord } from '../rules';
import { contentHash } from './hash';
import { buildCandidate, letterCounts, type DictWord, type Profile } from './place';
import { makeRng, seedToU64 } from './rng';
import { validateLevel } from './validate';

export const GENERATOR_ALGORITHM_VERSION = 1;
export { contentHash } from './hash';
export { validateLevel, type LevelIssue } from './validate';

// Профиль сложности детерминированно выводится из номера уровня (bigint) и лимитов Rules.
// Ранние уровни проще, поздние — больше слов/длиннее база; всё ограничено rules.limits.
function difficultyProfile(n: bigint, rules: Rules): Profile {
  const L = rules.limits;
  let words: number, baseMin: number, baseMax: number, tiles: number;
  if (n <= 10n) { words = 3; baseMin = 4; baseMax = 5; tiles = 6; }
  else if (n <= 30n) { words = 4; baseMin = 5; baseMax = 6; tiles = 7; }
  else if (n <= 100n) { words = 5; baseMin = 5; baseMax = 7; tiles = 8; }
  else { words = 6; baseMin = 6; baseMax = 7; tiles = 9; }
  const maxTiles = Math.max(2, Math.min(tiles, L.tilesMax));
  const bMin = Math.max(L.wordMinLen, Math.min(baseMin, L.gridMax, maxTiles));
  const bMax = Math.max(bMin, Math.min(baseMax, L.gridMax, maxTiles));
  const wordsTarget = Math.min(Math.max(2, words), L.wordsMax);
  return { wordsTarget, baseMin: bMin, baseMax: bMax, maxTiles };
}

// Аварийный последний резерв (только если во входных fallbacks нет ни одного валидного).
// Авторский, проверен валидатором; кот/ток с пересечением по «о».
const EMERGENCY_LEVEL: Level = (() => {
  const words: TargetWord[] = [
    { wordId: 'кот', text: 'кот', direction: 'across', cells: [{ x: 0, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 1 }] },
    { wordId: 'ток', text: 'ток', direction: 'down', cells: [{ x: 1, y: 0 }, { x: 1, y: 1 }, { x: 1, y: 2 }] },
  ];
  const tiles: LetterTile[] = [
    { index: 0, letter: 'к' }, { index: 1, letter: 'о' }, { index: 2, letter: 'т' },
  ];
  const level: Level = {
    formatVersion: 1, levelId: '', grid: { width: 3, height: 3 }, tiles, words,
    provenance: { source: 'fallback', generatorVersion: GENERATOR_ALGORITHM_VERSION, dictionaryVersion: '', seed: '0' },
  };
  level.levelId = 'lv0-' + contentHash(level);
  return level;
})();

function pickFallback(fallbacks: readonly Level[], rules: Rules, levelNumber: bigint, seedU64: bigint): Level {
  const valid = fallbacks.filter((f) => validateLevel(f, rules).length === 0);
  if (valid.length === 0) return EMERGENCY_LEVEL;
  const m = BigInt(valid.length);
  const idx = Number((((levelNumber + seedU64) % m) + m) % m);
  return valid[idx];
}

function finalize(chosen: Level, levelNumber: bigint, gen: GeneratorState, dict: Dictionary): { level: Level; generator: GeneratorState } {
  const seedStr = typeof gen.seed === 'string' ? gen.seed : '0';
  const hash = contentHash(chosen);
  const source = chosen.provenance?.source ?? 'fallback';
  const level: Level = {
    ...chosen,
    levelId: 'lv' + levelNumber.toString() + '-' + hash,
    provenance: {
      source,
      generatorVersion: GENERATOR_ALGORITHM_VERSION,
      dictionaryVersion: dict.version,
      seed: seedStr,
    },
  };
  const cursor = typeof gen.rngCursor === 'bigint' && gen.rngCursor >= 0n ? gen.rngCursor : 0n;
  const generator: GeneratorState = {
    algorithmVersion: GENERATOR_ALGORITHM_VERSION,
    seed: seedStr,
    rngCursor: cursor + 1n, // монотонный счётчик шагов генерации; PRNG потока = (seed, cursor)
    dictionaryVersion: dict.version,
    history: Array.isArray(gen.history) ? gen.history : [], // только читаем; обновляет слой переходов
  };
  return { level, generator };
}

// Тотальная ленивая генерация одного уровня. Бюджет <= rules.limits.generatorMaxAttempts.
// Каждый кандидат независимо валидируется и фильтруется по history (повторы).
// При исчерпании бюджета (включая нулевой) — детерминированный проверенный fallback.
// Без Math.random/времени/DOM/storage. history не изменяется.
export function generateNext(
  gen: GeneratorState,
  levelNumber: bigint,
  dict: Dictionary,
  rules: Rules,
  fallbacks: readonly Level[],
): { level: Level; generator: GeneratorState } {
  try {
    const seedStr = typeof gen.seed === 'string' ? gen.seed : '0';
    const seedU64 = seedToU64(seedStr);
    const cursor = typeof gen.rngCursor === 'bigint' && gen.rngCursor >= 0n ? gen.rngCursor : 0n;
    const rng = makeRng(seedU64, cursor);
    const attemptsRaw = rules.limits.generatorMaxAttempts;
    const attempts = Number.isInteger(attemptsRaw) && attemptsRaw > 0 ? attemptsRaw : 0;
    const history = new Set(Array.isArray(gen.history) ? gen.history : []);

    const texts = [...dict.words]
      .filter((w) => typeof w === 'string' && normalizeWord(w, 1) === w && w.length >= rules.limits.wordMinLen)
      .sort(); // детерминированный порядок (код-юниты), без локали
    const dictWords: DictWord[] = texts.map((text) => ({ text, counts: letterCounts(text) }));
    const profile = difficultyProfile(levelNumber, rules);

    let chosen: Level | null = null;
    for (let a = 0; a < attempts; a++) {
      const cand = buildCandidate(rng, dictWords, profile, rules, seedStr, dict.version, GENERATOR_ALGORITHM_VERSION);
      if (!cand) continue;
      if (validateLevel(cand, rules).length > 0) continue;
      if (history.has(contentHash(cand))) continue;
      chosen = cand;
      break;
    }
    if (!chosen) chosen = pickFallback(fallbacks, rules, levelNumber, seedU64);
    return finalize(chosen, levelNumber, gen, dict);
  } catch {
    return finalize(EMERGENCY_LEVEL, levelNumber, gen, dict);
  }
}
