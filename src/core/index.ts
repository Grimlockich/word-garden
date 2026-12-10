// Word Garden — публичный API чистого ядра (garden-011-state-machine).
// Контракты: docs/contracts.md §6–§8; общие типы: src/contracts.ts.
// Ядро не обращается к DOM, storage и сети; контент (словарь, стартовые уровни,
// fallback-уровни) передаётся снаружи. Генератор — соседний модуль src/generator.
export { reduce } from './reduce';
export { createNewGame } from './newGame';
export { GENERATOR_ALGORITHM_VERSION } from './helpers';
export type {
  Action,
  ActionResult,
  Dictionary,
  GameState,
  Level,
  Rules,
} from '../contracts';
