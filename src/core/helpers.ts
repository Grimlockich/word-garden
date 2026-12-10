// Word Garden — чистые вспомогательные функции ядра (garden-011-state-machine).
// Без DOM, storage, сети, Date и Math.random. Все функции детерминированы.
import type {
  CellKey,
  FoundBy,
  Level,
  LetterIndex,
  Rules,
  TargetWord,
  WordId,
} from '../contracts';
import { cellKey } from '../rules';
import { validateLevel } from '../generator/index';

/** GENERATOR_ALGORITHM_VERSION (docs/contracts.md §1). */
export const GENERATOR_ALGORITHM_VERSION = 1;

/** Тождественный порядок круга букв: индексы плиток в порядке level.tiles (L1). */
export function identityTray(level: Level): LetterIndex[] {
  return level.tiles.map((tile) => tile.index);
}

/** Ключи клеток слова в порядке его букв. */
export function wordCellKeys(word: TargetWord): CellKey[] {
  return word.cells.map(cellKey);
}

/** Уникальные отсортированные ключи (лексикографически, детерминированно). */
export function sortedUniqueKeys(keys: Iterable<CellKey>): CellKey[] {
  return [...new Set(keys)].sort();
}

/** Слово полностью открыто, если все его клетки есть среди открытых. */
export function isWordFullyRevealed(
  word: TargetWord,
  revealed: ReadonlySet<CellKey>,
): boolean {
  return word.cells.every((c) => revealed.has(cellKey(c)));
}

export function hasWord(foundWords: Record<WordId, FoundBy>, wordId: WordId): boolean {
  return Object.prototype.hasOwnProperty.call(foundWords, wordId);
}

/** Все слова уровня найдены (реестр foundWords — единственный источник, I3/I4). */
export function allWordsFound(level: Level, foundWords: Record<WordId, FoundBy>): boolean {
  return level.words.every((w) => hasWord(foundWords, w.wordId));
}

/**
 * Автооткрытие слов, ставших полностью открытыми (D1): 'revealed', без наград.
 * Порядок opened — порядок level.words. Входной реестр не мутируется.
 */
export function collectAutoOpened(
  level: Level,
  foundWords: Record<WordId, FoundBy>,
  revealed: ReadonlySet<CellKey>,
): { foundWords: Record<WordId, FoundBy>; opened: WordId[] } {
  const next: Record<WordId, FoundBy> = { ...foundWords };
  const opened: WordId[] = [];
  for (const word of level.words) {
    if (!hasWord(next, word.wordId) && isWordFullyRevealed(word, revealed)) {
      next[word.wordId] = 'revealed';
      opened.push(word.wordId);
    }
  }
  return { foundWords: next, opened };
}

/**
 * Владение history — слой переходов (docs/contracts.md §8): generateNext только
 * читает history; добавление contentHash и обрезку до historyLimit делает ядро.
 * Новые элементы в конце; кольцо ограничено limit.
 */
export function appendHistory(
  history: readonly string[],
  hash: string,
  limit: number,
): string[] {
  if (limit <= 0) return [];
  const next = [...history, hash];
  return next.length > limit ? next.slice(next.length - limit) : next;
}

/** order — перестановка индексов плиток: та же длина, целые в диапазоне, без дублей. */
export function isPermutation(order: readonly number[], tileCount: number): boolean {
  if (order.length !== tileCount) return false;
  const seen = new Set<number>();
  for (const index of order) {
    if (!Number.isInteger(index) || index < 0 || index >= tileCount || seen.has(index)) {
      return false;
    }
    seen.add(index);
  }
  return true;
}

/**
 * Защита контракта контента: стартовые уровни и результат generateNext обязаны
 * быть валидны по L1–L7. Невалидный контент — нарушение контракта (не игровой
 * путь): явный отказ вместо невозможного состояния. На валидном состоянии
 * исключений нет.
 */
export function assertValidLevel(level: Level, rules: Rules): void {
  const issues = validateLevel(level, rules);
  if (issues.length > 0) {
    throw new Error(
      `Word Garden: невалидный уровень "${level.levelId}": ${issues.join(', ')}`,
    );
  }
}
