// Word Garden — чистый редьюсер переходов состояния (docs/contracts.md §7).
// Тотален на валидном состоянии: неизвестное/невалидное действие → результат-отказ
// и та же ссылка состояния. Без DOM, storage, сети, Date и Math.random.
// Награды идемпотентны: реестр foundWords + status (I8), отдельных флагов нет.
import type {
  Action,
  ActionResult,
  CellKey,
  Dictionary,
  GameState,
  Level,
  Rules,
} from '../contracts';
import { cellKey, normalizeWord } from '../rules';
import { contentHash, generateNext } from '../generator/index';
import {
  allWordsFound,
  appendHistory,
  assertValidLevel,
  collectAutoOpened,
  hasWord,
  identityTray,
  isPermutation,
  sortedUniqueKeys,
  wordCellKeys,
} from './helpers';

type Transition = { state: GameState; result: ActionResult };

/** Отказ: состояние не меняется, возвращается та же ссылка. */
function refuse(state: GameState, result: ActionResult): Transition {
  return { state, result };
}

export function reduce(
  state: GameState,
  action: Action,
  rules: Rules,
  dict: Dictionary,
  starters: readonly Level[],
  fallbacks: readonly Level[],
): Transition {
  if (action === null || typeof action !== 'object') {
    return refuse(state, { kind: 'unknownAction' });
  }
  switch (action.type) {
    case 'grantCoins':
      return grantCoins(state, rules);
    case 'grantHint':
      return grantHint(state, rules);
    case 'submitAnswer':
      return submitAnswer(state, action.indices, rules);
    case 'useHint':
      return useHint(state, rules);
    case 'shuffleTray':
      return shuffleTray(state, action.order);
    case 'advanceLevel':
      return advanceLevel(state, rules, dict, starters, fallbacks);
    default:
      return refuse(state, { kind: 'unknownAction' });
  }
}

/** [Ф] Ровно +50n монет; подсказки не меняются. Всегда успешно, без ограничений. */
function grantCoins(state: GameState, rules: Rules): Transition {
  const coins = state.resources.coins + rules.fixedGrants.coins;
  const hints = state.resources.hints;
  return {
    state: { ...state, resources: { coins, hints } },
    result: { kind: 'coinsGranted', amount: rules.fixedGrants.coins, coins, hints },
  };
}

/** [Ф] Ровно +1n подсказок; монеты не меняются. Начисление ≠ применение. */
function grantHint(state: GameState, rules: Rules): Transition {
  const coins = state.resources.coins;
  const hints = state.resources.hints + rules.fixedGrants.hints;
  return {
    state: { ...state, resources: { coins, hints } },
    result: { kind: 'hintGranted', amount: rules.fixedGrants.hints, coins, hints },
  };
}

/**
 * Порядок проверок: пустой → дубль индекса → индекс вне диапазона →
 * слово из плиток → не целевое → уже найдено. Принятие открывает все клетки
 * слова, платит perWord только за 'entered', автооткрывает пересечения без
 * наград и выплачивает бонус завершения ровно один раз в этом же переходе.
 */
function submitAnswer(
  state: GameState,
  indices: readonly number[],
  rules: Rules,
): Transition {
  if (!Array.isArray(indices) || indices.length === 0) {
    return refuse(state, { kind: 'answerInvalid', reason: 'empty' });
  }
  const seen = new Set<number>();
  for (const index of indices) {
    if (seen.has(index)) {
      return refuse(state, { kind: 'answerInvalid', reason: 'duplicate-index' });
    }
    seen.add(index);
  }
  const tileCount = state.level.tiles.length;
  for (const index of indices) {
    if (!Number.isInteger(index) || index < 0 || index >= tileCount) {
      return refuse(state, { kind: 'answerInvalid', reason: 'index-out-of-range' });
    }
  }
  const raw = indices.map((index) => state.level.tiles[index].letter).join('');
  const text = normalizeWord(raw, rules.limits.wordMinLen);
  if (text === null) {
    return refuse(state, { kind: 'answerNotTarget', text: raw });
  }
  const target = state.level.words.find((word) => word.text === text);
  if (!target) {
    return refuse(state, { kind: 'answerNotTarget', text: raw });
  }
  if (hasWord(state.foundWords, target.wordId)) {
    return refuse(state, { kind: 'answerAlreadyFound', wordId: target.wordId });
  }

  const revealedSet = new Set<CellKey>(state.revealedCells);
  const wordKeys = wordCellKeys(target);
  for (const key of wordKeys) revealedSet.add(key);

  const entered: Record<string, 'entered' | 'revealed'> = {
    ...state.foundWords,
    [target.wordId]: 'entered',
  };
  const auto = collectAutoOpened(state.level, entered, revealedSet);
  const completedNow = allWordsFound(state.level, auto.foundWords);
  const completionBonus = completedNow ? rules.rewards.completion : 0n;
  const coins = state.resources.coins + rules.rewards.perWord + completionBonus;

  return {
    state: {
      ...state,
      status: completedNow ? 'completed' : state.status,
      foundWords: auto.foundWords,
      revealedCells: sortedUniqueKeys(revealedSet),
      resources: { coins, hints: state.resources.hints },
    },
    result: {
      kind: 'answerAccepted',
      wordId: target.wordId,
      revealed: wordKeys,
      alsoOpenedWords: auto.opened,
      wordReward: rules.rewards.perWord,
      completedNow,
      completionBonus,
      coins,
    },
  };
}

/**
 * Атомарная подсказка (D1/D4): списание ровно 1n только при успешном открытии
 * ровно одной клетки. Цель детерминирована: первое ненайденное слово в порядке
 * level.words, первая скрытая клетка в порядке его cells. Пересечения учитываются
 * автоматически. Завершение через подсказку платит бонус один раз в том же переходе.
 */
function useHint(state: GameState, rules: Rules): Transition {
  if (state.resources.hints === 0n) {
    return refuse(state, { kind: 'hintNoStock' });
  }
  const revealedSet = new Set<CellKey>(state.revealedCells);
  let targetCell: CellKey | null = null;
  for (const word of state.level.words) {
    if (hasWord(state.foundWords, word.wordId)) continue;
    for (const coord of word.cells) {
      const key = cellKey(coord);
      if (!revealedSet.has(key)) {
        targetCell = key;
        break;
      }
    }
    if (targetCell !== null) break;
  }
  if (targetCell === null) {
    return refuse(state, { kind: 'hintNoTarget' });
  }

  revealedSet.add(targetCell);
  const auto = collectAutoOpened(state.level, state.foundWords, revealedSet);
  const completedNow = allWordsFound(state.level, auto.foundWords);
  const completionBonus = completedNow ? rules.rewards.completion : 0n;
  const hints = state.resources.hints - 1n;
  const coins = state.resources.coins + completionBonus;

  return {
    state: {
      ...state,
      status: completedNow ? 'completed' : state.status,
      foundWords: auto.foundWords,
      revealedCells: sortedUniqueKeys(revealedSet),
      resources: { coins, hints },
    },
    result: {
      kind: 'hintApplied',
      cell: targetCell,
      hintsLeft: hints,
      openedWords: auto.opened,
      completedNow,
      completionBonus,
      coins,
    },
  };
}

/** Shuffle меняет только trayOrder; order обязан быть перестановкой индексов (D5). */
function shuffleTray(state: GameState, order: readonly number[]): Transition {
  if (!Array.isArray(order) || !isPermutation(order, state.level.tiles.length)) {
    return refuse(state, { kind: 'shuffleInvalid' });
  }
  const trayOrder = [...order];
  return {
    state: { ...state, trayOrder },
    result: { kind: 'trayShuffled', order: trayOrder },
  };
}

/**
 * Продолжение только при status='completed'. Ровно один переход вперёд:
 * levelNumber += 1n; n <= starterLevels → starters[n-1], иначе generateNext.
 * Ядро владеет history: добавляет contentHash нового уровня для любого источника
 * (starter/generated/fallback) и обрезает до historyLimit. Ресурсы переносятся,
 * прогресс сбрасывается, trayOrder тождественный. Это не наградная операция.
 */
function advanceLevel(
  state: GameState,
  rules: Rules,
  dict: Dictionary,
  starters: readonly Level[],
  fallbacks: readonly Level[],
): Transition {
  if (state.status !== 'completed') {
    return refuse(state, { kind: 'advanceNotCompleted' });
  }
  const levelNumber = state.levelNumber + 1n;
  let level: Level;
  let generator = state.generator;
  const starterIndex = Number(levelNumber) - 1;
  if (levelNumber <= BigInt(rules.limits.starterLevels) && starters[starterIndex]) {
    level = starters[starterIndex];
  } else {
    const generated = generateNext(state.generator, levelNumber, dict, rules, fallbacks);
    level = generated.level;
    generator = generated.generator;
  }
  assertValidLevel(level, rules);
  const history = appendHistory(
    generator.history,
    contentHash(level),
    rules.limits.historyLimit,
  );
  return {
    state: {
      ...state,
      levelNumber,
      status: 'playing',
      level,
      trayOrder: identityTray(level),
      foundWords: {},
      revealedCells: [],
      resources: state.resources,
      generator: { ...generator, dictionaryVersion: dict.version, history },
    },
    result: {
      kind: 'advanced',
      levelNumber,
      levelId: level.levelId,
      source: level.provenance.source,
    },
  };
}
