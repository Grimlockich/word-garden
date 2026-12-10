// Word Garden — создание новой игры (docs/contracts.md §7, §8).
// Чистая функция: без DOM, storage, сети, Date и Math.random.
import type { GameState, Level, Rules } from '../contracts';
import { contentHash } from '../generator/index';
import {
  GENERATOR_ALGORITHM_VERSION,
  appendHistory,
  assertValidLevel,
  identityTray,
} from './helpers';

/**
 * levelNumber=1n, starters[0], trayOrder тождественный, ресурсы=initialResources.
 * history первого стартового уровня пишет ядро (generateNext не пишет history).
 * dictionaryVersion берётся из provenance стартового уровня: runtime-словарь
 * в createNewGame не передаётся и на первый уровень не влияет.
 */
export function createNewGame(
  rules: Rules,
  seed: string,
  starters: readonly Level[],
): GameState {
  const level = starters[0];
  if (!level) {
    throw new Error('Word Garden: createNewGame требует хотя бы один стартовый уровень');
  }
  assertValidLevel(level, rules);
  return {
    levelNumber: 1n,
    status: 'playing',
    level,
    trayOrder: identityTray(level),
    foundWords: {},
    revealedCells: [],
    resources: {
      coins: rules.initialResources.coins,
      hints: rules.initialResources.hints,
    },
    generator: {
      algorithmVersion: GENERATOR_ALGORITHM_VERSION,
      seed,
      rngCursor: 0n,
      dictionaryVersion: level.provenance.dictionaryVersion,
      history: appendHistory([], contentHash(level), rules.limits.historyLimit),
    },
  };
}
