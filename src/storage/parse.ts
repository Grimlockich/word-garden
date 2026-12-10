import type {
  FoundBy,
  GameState,
  Level,
  SaveLoadResult,
  TargetWord,
} from '../contracts';
import { RULES, cellKey } from '../rules';
import { validateLevel } from '../generator/index';
import {
  LEVEL_FORMAT_VERSION,
  SAVE_FORMAT_VERSION,
  UINT64_MAX,
  UINT64_MAX_DIGITS,
  MAX_RAW_LENGTH,
  MAX_METADATA_LENGTH,
  parseDecimal,
} from './constants';

// Total load path (contracts §9): never throws, never partially "repairs" a
// save. Order: envelope -> versions -> schema (types / decimal regex / integer
// coords) -> validateLevel -> state invariants I1-I7. Any violation rejects the
// whole document; the caller starts a new game and notifies the player.

type FailReason = 'invalid-json' | 'unsupported-version' | 'schema' | 'invariants';

class ParseFail extends Error {
  constructor(readonly reason: FailReason, readonly detail: string) {
    super(detail);
  }
}

function fail(reason: FailReason, detail: string): never {
  throw new ParseFail(reason, detail);
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isNonNegInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
}

// Non-resource metadata string: bounded length (resource decimals are exempt).
function isMetaString(v: unknown): v is string {
  return typeof v === 'string' && v.length <= MAX_METADATA_LENGTH;
}

// Early length guard run BEFORE any .map/allocation so a hostile oversized array
// is refused in O(1) instead of being copied/iterated. Limits come from RULES.
function boundArray(arr: unknown[], max: number, label: string): void {
  if (arr.length > max) fail('invariants', `${label} exceeds limit ${max} (got ${arr.length})`);
}

function hasOwn(o: Record<string, unknown>, k: string): boolean {
  return Object.prototype.hasOwnProperty.call(o, k);
}

// Keys that must never be trusted/copied from an untrusted document.
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function readLevel(lv: unknown): Level {
  if (!isObj(lv)) fail('schema', 'level is not an object');
  const fv = lv.formatVersion;
  if (typeof fv !== 'number' || !Number.isInteger(fv)) fail('schema', 'level.formatVersion');
  if (fv !== LEVEL_FORMAT_VERSION) fail('unsupported-version', `level.formatVersion ${fv}`);
  if (typeof lv.levelId !== 'string' || lv.levelId.length === 0 || lv.levelId.length > MAX_METADATA_LENGTH) {
    fail('schema', 'level.levelId');
  }

  const grid = lv.grid;
  if (!isObj(grid)) fail('schema', 'level.grid');
  if (!isNonNegInt(grid.width) || !isNonNegInt(grid.height)) fail('schema', 'level.grid dims');
  // Early grid bound (semantic limit -> invariants) before any cell work.
  if (grid.width > RULES.limits.gridMax || grid.height > RULES.limits.gridMax) {
    fail('invariants', `level.grid exceeds gridMax ${RULES.limits.gridMax}`);
  }

  if (!Array.isArray(lv.tiles)) fail('schema', 'level.tiles');
  boundArray(lv.tiles, RULES.limits.tilesMax, 'level.tiles');
  const tiles = lv.tiles.map((t) => {
    if (!isObj(t)) fail('schema', 'tile');
    if (!isNonNegInt(t.index)) fail('schema', 'tile.index');
    if (typeof t.letter !== 'string' || t.letter.length !== 1) fail('schema', 'tile.letter');
    return { index: t.index, letter: t.letter };
  });

  if (!Array.isArray(lv.words)) fail('schema', 'level.words');
  boundArray(lv.words, RULES.limits.wordsMax, 'level.words');
  const words: TargetWord[] = lv.words.map((w) => {
    if (!isObj(w)) fail('schema', 'word');
    if (typeof w.wordId !== 'string' || w.wordId.length === 0 || w.wordId.length > MAX_METADATA_LENGTH) {
      fail('schema', 'word.wordId');
    }
    if (typeof w.text !== 'string' || w.text.length > RULES.limits.tilesMax) fail('schema', 'word.text');
    if (w.direction !== 'across' && w.direction !== 'down') fail('schema', 'word.direction');
    if (!Array.isArray(w.cells)) fail('schema', 'word.cells');
    boundArray(w.cells, RULES.limits.gridMax, 'word.cells');
    const cells = w.cells.map((c) => {
      if (!isObj(c)) fail('schema', 'cell');
      if (!isNonNegInt(c.x) || !isNonNegInt(c.y)) fail('schema', 'cell coords');
      return { x: c.x, y: c.y };
    });
    return { wordId: w.wordId, text: w.text, direction: w.direction, cells };
  });

  const pv = lv.provenance;
  if (!isObj(pv)) fail('schema', 'level.provenance');
  if (pv.source !== 'starter' && pv.source !== 'generated' && pv.source !== 'fallback') {
    fail('schema', 'provenance.source');
  }
  if (!isNonNegInt(pv.generatorVersion)) fail('schema', 'provenance.generatorVersion');
  if (!isMetaString(pv.dictionaryVersion)) fail('schema', 'provenance.dictionaryVersion');
  // uint64 seed: cheap digit-count guard before BigInt (max 20 digits).
  if (typeof pv.seed !== 'string' || pv.seed.length > UINT64_MAX_DIGITS) {
    fail('schema', 'provenance.seed uint64 decimal');
  }
  const pseed = parseDecimal(pv.seed);
  if (pseed === null || pseed > UINT64_MAX) fail('schema', 'provenance.seed uint64 decimal');

  return {
    formatVersion: LEVEL_FORMAT_VERSION,
    levelId: lv.levelId,
    grid: { width: grid.width, height: grid.height },
    tiles,
    words,
    provenance: {
      source: pv.source,
      generatorVersion: pv.generatorVersion,
      dictionaryVersion: pv.dictionaryVersion,
      seed: pv.seed as string,
    },
  };
}

function checkInvariants(state: GameState): void {
  const { level, trayOrder, foundWords, revealedCells, status, generator } = state;

  // I1: trayOrder is a permutation of the tile indices (same multiset).
  const tileIndices = level.tiles.map((t) => t.index).sort((a, b) => a - b);
  const traySorted = trayOrder.slice().sort((a, b) => a - b);
  if (traySorted.length !== tileIndices.length) fail('invariants', 'trayOrder length');
  for (let i = 0; i < tileIndices.length; i++) {
    if (traySorted[i] !== tileIndices[i]) fail('invariants', 'trayOrder not a permutation');
  }

  // Cells covered by at least one word (the only legal reveal targets).
  const covered = new Set<string>();
  for (const w of level.words) for (const c of w.cells) covered.add(cellKey(c));

  // I2: revealedCells unique, sorted (canonical lexicographic CellKey order),
  // and every entry is a real covered cell.
  const revealedSet = new Set(revealedCells);
  if (revealedSet.size !== revealedCells.length) fail('invariants', 'revealedCells duplicates');
  for (const k of revealedCells) {
    if (!covered.has(k)) fail('invariants', `revealedCell not covered: ${k}`);
  }
  const sorted = revealedCells.slice().sort();
  for (let i = 0; i < revealedCells.length; i++) {
    if (revealedCells[i] !== sorted[i]) fail('invariants', 'revealedCells not sorted');
  }

  // I3: foundWords keys are exactly the words whose cells are all revealed.
  const openedWords = new Set<string>();
  for (const w of level.words) {
    if (w.cells.every((c) => revealedSet.has(cellKey(c)))) openedWords.add(w.wordId);
  }
  const foundKeys = Object.keys(foundWords);
  if (foundKeys.length !== openedWords.size) fail('invariants', 'foundWords count mismatch');
  for (const k of foundKeys) {
    if (!openedWords.has(k)) fail('invariants', `foundWords key not fully revealed: ${k}`);
  }

  // I4: status === 'completed' iff every word is found.
  const allFound = level.words.every((w) => hasOwn(foundWords, w.wordId));
  if ((status === 'completed') !== allFound) fail('invariants', 'status/foundWords mismatch');

  // I5 (resources >= 0) and I6 (levelNumber >= 1) are guaranteed by the decimal
  // schema; level validity (I6) was checked via validateLevel. I7: history bound.
  if (generator.history.length > RULES.limits.historyLimit) {
    fail('invariants', 'generator.history exceeds historyLimit');
  }
}

function parseInner(raw: string): SaveLoadResult {
  // Protective input-size guard BEFORE JSON.parse. This bounds untrusted work
  // (parse + BigInt) without imposing any gameplay cap on resource bigints.
  if (typeof raw !== 'string') fail('schema', 'save is not a string');
  if (raw.length > MAX_RAW_LENGTH) {
    fail('schema', `save exceeds ${MAX_RAW_LENGTH} code units (got ${raw.length}); not persisted`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    fail('invalid-json', e instanceof Error ? e.message : String(e));
  }
  if (!isObj(parsed)) fail('schema', 'envelope is not an object');

  // Versions first. Unknown/future saveVersion is refused, not reinterpreted.
  const sv = parsed.saveVersion;
  if (typeof sv !== 'number' || !Number.isInteger(sv)) fail('schema', 'saveVersion');
  if (sv !== SAVE_FORMAT_VERSION) fail('unsupported-version', `saveVersion ${sv}`);
  // rulesVersion mismatch is NOT a rejection (current Rules apply); only its
  // presence/type is part of the envelope schema.
  if (typeof parsed.rulesVersion !== 'number' || !Number.isInteger(parsed.rulesVersion)) {
    fail('schema', 'rulesVersion');
  }
  if (!isMetaString(parsed.savedAt)) fail('schema', 'savedAt');

  const st = parsed.state;
  if (!isObj(st)) fail('schema', 'state');

  const levelNumber = parseDecimal(st.levelNumber);
  if (levelNumber === null) fail('schema', 'levelNumber decimal');
  if (levelNumber < 1n) fail('invariants', 'levelNumber >= 1');

  const status = st.status;
  if (status !== 'playing' && status !== 'completed') fail('schema', 'status');

  const level = readLevel(st.level);

  if (!Array.isArray(st.trayOrder)) fail('schema', 'trayOrder');
  boundArray(st.trayOrder, RULES.limits.tilesMax, 'trayOrder');
  const trayOrder = st.trayOrder.map((v) => {
    if (!isNonNegInt(v)) fail('schema', 'trayOrder index');
    return v;
  });

  if (!isObj(st.foundWords)) fail('schema', 'foundWords');
  const foundEntries: Array<[string, FoundBy]> = [];
  for (const [k, v] of Object.entries(st.foundWords)) {
    if (FORBIDDEN_KEYS.has(k)) fail('schema', `foundWords forbidden key: ${k}`);
    if (k.length > MAX_METADATA_LENGTH) fail('schema', 'foundWords key too long');
    if (v !== 'entered' && v !== 'revealed') fail('schema', 'foundWords value');
    foundEntries.push([k, v]);
  }
  const foundWords = Object.fromEntries(foundEntries) as Record<string, FoundBy>;

  if (!Array.isArray(st.revealedCells)) fail('schema', 'revealedCells');
  boundArray(st.revealedCells, RULES.limits.gridMax * RULES.limits.gridMax, 'revealedCells');
  const revealedCells = st.revealedCells.map((v) => {
    if (!isMetaString(v)) fail('schema', 'revealedCell');
    return v;
  });

  const res = st.resources;
  if (!isObj(res)) fail('schema', 'resources');
  const coins = parseDecimal(res.coins);
  if (coins === null) fail('schema', 'resources.coins decimal');
  const hints = parseDecimal(res.hints);
  if (hints === null) fail('schema', 'resources.hints decimal');

  const gen = st.generator;
  if (!isObj(gen)) fail('schema', 'generator');
  // algorithmVersion mismatch is handled by M1 after load, not rejected here.
  if (!isNonNegInt(gen.algorithmVersion)) fail('schema', 'generator.algorithmVersion');
  if (typeof gen.seed !== 'string' || gen.seed.length > UINT64_MAX_DIGITS) {
    fail('schema', 'generator.seed uint64 decimal');
  }
  const gseed = parseDecimal(gen.seed);
  if (gseed === null || gseed > UINT64_MAX) fail('schema', 'generator.seed uint64 decimal');
  const rngCursor = parseDecimal(gen.rngCursor);
  if (rngCursor === null) fail('schema', 'generator.rngCursor decimal');
  if (!isMetaString(gen.dictionaryVersion)) fail('schema', 'generator.dictionaryVersion');
  if (!Array.isArray(gen.history)) fail('schema', 'generator.history');
  boundArray(gen.history, RULES.limits.historyLimit, 'generator.history');
  const history = gen.history.map((h) => {
    if (!isMetaString(h)) fail('schema', 'generator.history item');
    return h;
  });

  const state: GameState = {
    levelNumber,
    status,
    level,
    trayOrder,
    foundWords,
    revealedCells,
    resources: { coins, hints },
    generator: {
      algorithmVersion: gen.algorithmVersion,
      seed: gen.seed as string,
      rngCursor,
      dictionaryVersion: gen.dictionaryVersion,
      history,
    },
  };

  // Level semantics are owned by the generator's validateLevel.
  let issues: string[];
  try {
    issues = validateLevel(state.level, RULES);
  } catch (e) {
    fail('invariants', `validateLevel threw: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (!Array.isArray(issues)) fail('invariants', 'validateLevel result');
  if (issues.length > 0) fail('invariants', `level invalid: ${issues.join(', ')}`);

  checkInvariants(state);
  return { ok: true, state };
}

export function parseSave(raw: string): SaveLoadResult {
  try {
    return parseInner(raw);
  } catch (e) {
    if (e instanceof ParseFail) return { ok: false, reason: e.reason, detail: e.detail };
    // Defensive: parseSave is total and must never throw outward.
    return { ok: false, reason: 'schema', detail: e instanceof Error ? e.message : String(e) };
  }
}
