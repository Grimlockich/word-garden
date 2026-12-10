import type { Level, LetterTile, TargetWord } from '../contracts';
import { contentHash } from '../generator/hash';
import { DICTIONARY } from './dictionary';

// Авторские уровни, размещённые вручную и проверенные validateLevel.
// Буквы клеток выводятся из words (единственный источник правды).
// levelId стартеров соответствует их позиции (lv1..lv3); fallback-уровни получают
// lv0-<hash> и перемаркировываются generateNext под фактический номер уровня.

interface WordSpec { text: string; direction: 'across' | 'down'; cells: [number, number][]; }

function makeLevel(
  levelNumber: number, source: 'starter' | 'fallback',
  grid: { width: number; height: number }, tileLetters: string[], specs: WordSpec[],
): Level {
  const words: TargetWord[] = specs.map((s) => ({
    wordId: s.text, text: s.text, direction: s.direction,
    cells: s.cells.map(([x, y]) => ({ x, y })),
  }));
  const tiles: LetterTile[] = tileLetters.map((letter, i) => ({ index: i, letter }));
  const level: Level = {
    formatVersion: 1, levelId: '', grid, tiles, words,
    provenance: {
      source, generatorVersion: 1, dictionaryVersion: DICTIONARY.version, seed: '0',
    },
  };
  level.levelId = 'lv' + levelNumber + '-' + contentHash(level);
  return level;
}

// Стартер 1: лес / село / осел (пересечения по «с» и «о»).
const STARTER_1 = makeLevel(1, 'starter', { width: 6, height: 4 }, ['л', 'е', 'с', 'о'], [
  { text: 'лес', direction: 'across', cells: [[0, 0], [1, 0], [2, 0]] },
  { text: 'село', direction: 'down', cells: [[2, 0], [2, 1], [2, 2], [2, 3]] },
  { text: 'осел', direction: 'across', cells: [[2, 3], [3, 3], [4, 3], [5, 3]] },
]);

// Стартер 2: мама / папа / лама / лапа (повторяющиеся буквы а, п).
const STARTER_2 = makeLevel(2, 'starter', { width: 4, height: 4 }, ['а', 'а', 'м', 'м', 'п', 'п', 'л'], [
  { text: 'мама', direction: 'across', cells: [[0, 1], [1, 1], [2, 1], [3, 1]] },
  { text: 'папа', direction: 'down', cells: [[1, 0], [1, 1], [1, 2], [1, 3]] },
  { text: 'лама', direction: 'down', cells: [[3, 0], [3, 1], [3, 2], [3, 3]] },
  { text: 'лапа', direction: 'across', cells: [[0, 3], [1, 3], [2, 3], [3, 3]] },
]);

// Стартер 3: работа / брат / борт / рота / рот.
const STARTER_3 = makeLevel(3, 'starter', { width: 6, height: 7 }, ['р', 'а', 'а', 'б', 'о', 'т'], [
  { text: 'работа', direction: 'across', cells: [[0, 3], [1, 3], [2, 3], [3, 3], [4, 3], [5, 3]] },
  { text: 'брат', direction: 'down', cells: [[2, 3], [2, 4], [2, 5], [2, 6]] },
  { text: 'борт', direction: 'down', cells: [[4, 0], [4, 1], [4, 2], [4, 3]] },
  { text: 'рота', direction: 'across', cells: [[0, 6], [1, 6], [2, 6], [3, 6]] },
  { text: 'рот', direction: 'across', cells: [[3, 1], [4, 1], [5, 1]] },
]);

export const STARTERS: Level[] = [STARTER_1, STARTER_2, STARTER_3];

// Fallback 1: кот / ток / скот.
const FALLBACK_1 = makeLevel(0, 'fallback', { width: 5, height: 3 }, ['к', 'о', 'т', 'с'], [
  { text: 'кот', direction: 'across', cells: [[0, 0], [1, 0], [2, 0]] },
  { text: 'ток', direction: 'down', cells: [[2, 0], [2, 1], [2, 2]] },
  { text: 'скот', direction: 'across', cells: [[1, 2], [2, 2], [3, 2], [4, 2]] },
]);

// Fallback 2: лиса / сила / лис.
const FALLBACK_2 = makeLevel(0, 'fallback', { width: 5, height: 4 }, ['л', 'и', 'с', 'а'], [
  { text: 'лиса', direction: 'across', cells: [[0, 0], [1, 0], [2, 0], [3, 0]] },
  { text: 'сила', direction: 'down', cells: [[2, 0], [2, 1], [2, 2], [2, 3]] },
  { text: 'лис', direction: 'across', cells: [[2, 2], [3, 2], [4, 2]] },
]);

// Fallback 3: колокол / кол / око (повторяющиеся к, о, л).
const FALLBACK_3 = makeLevel(0, 'fallback', { width: 7, height: 3 }, ['к', 'к', 'о', 'о', 'о', 'л', 'л'], [
  { text: 'колокол', direction: 'across', cells: [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [6, 0]] },
  { text: 'кол', direction: 'down', cells: [[0, 0], [0, 1], [0, 2]] },
  { text: 'око', direction: 'down', cells: [[3, 0], [3, 1], [3, 2]] },
]);

// Fallback 4: погода / гора / рог.
const FALLBACK_4 = makeLevel(0, 'fallback', { width: 6, height: 4 }, ['п', 'о', 'о', 'г', 'д', 'а', 'р'], [
  { text: 'погода', direction: 'across', cells: [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0]] },
  { text: 'гора', direction: 'down', cells: [[2, 0], [2, 1], [2, 2], [2, 3]] },
  { text: 'рог', direction: 'across', cells: [[2, 2], [3, 2], [4, 2]] },
]);

export const FALLBACKS: Level[] = [FALLBACK_1, FALLBACK_2, FALLBACK_3, FALLBACK_4];
