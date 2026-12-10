import type { GameState, Level, Rules } from '../contracts';
import { SAVE_FORMAT_VERSION, toDecimal } from './constants';

// Serialize a valid in-memory GameState to the persisted JSON envelope.
// BigInt is not JSON-safe: every bigint field becomes a canonical DecimalString.
// The current level and full generator state are persisted so a dictionary
// update or reload never loses the grid in progress (contracts §8/§9).

/** Rebuild a clean, JSON-safe Level with exactly the contract fields. */
function cleanLevel(level: Level): Level {
  return {
    formatVersion: level.formatVersion,
    levelId: level.levelId,
    grid: { width: level.grid.width, height: level.grid.height },
    tiles: level.tiles.map((t) => ({ index: t.index, letter: t.letter })),
    words: level.words.map((w) => ({
      wordId: w.wordId,
      text: w.text,
      direction: w.direction,
      cells: w.cells.map((c) => ({ x: c.x, y: c.y })),
    })),
    provenance: {
      source: level.provenance.source,
      generatorVersion: level.provenance.generatorVersion,
      dictionaryVersion: level.provenance.dictionaryVersion,
      seed: level.provenance.seed,
    },
  };
}

export function serializeSave(state: GameState, rules: Rules, savedAt: string): string {
  // Build the persisted shape field-by-field so no bigint/undefined/Map/Set or
  // stray prototype keys can leak into the document.
  const persisted = {
    levelNumber: toDecimal(state.levelNumber),
    status: state.status,
    level: cleanLevel(state.level),
    trayOrder: state.trayOrder.slice(),
    foundWords: Object.fromEntries(Object.entries(state.foundWords)),
    revealedCells: state.revealedCells.slice(),
    resources: {
      coins: toDecimal(state.resources.coins),
      hints: toDecimal(state.resources.hints),
    },
    generator: {
      algorithmVersion: state.generator.algorithmVersion,
      seed: state.generator.seed,
      rngCursor: toDecimal(state.generator.rngCursor),
      dictionaryVersion: state.generator.dictionaryVersion,
      history: state.generator.history.slice(),
    },
  };

  const envelope = {
    saveVersion: SAVE_FORMAT_VERSION,
    rulesVersion: rules.rulesVersion,
    savedAt,
    state: persisted,
  };

  return JSON.stringify(envelope);
}
