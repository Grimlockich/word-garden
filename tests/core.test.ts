// Word Garden — exhaustive unit-тесты чистого ядра (garden-011-state-machine).
// Фикстуры собственные (в этом файле); src/content не используется и не меняется.
// Генератор мокируется: тесты ядра независимы от реализации соседнего специалиста.
// Без DOM/сети/Date/Math.random в проверяемом коде; детерминированные сценарии.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  Action,
  Dictionary,
  GameState,
  GeneratorState,
  Level,
  Rules,
} from '../src/contracts';
import { RULES, cellKey } from '../src/rules';
import { createNewGame, reduce } from '../src/core/index';
import {
  contentHash,
  generateNext,
  validateLevel,
} from '../src/generator/index';

vi.mock('../src/generator/index', () => ({
  generateNext: vi.fn(),
  contentHash: vi.fn(
    (level: { words: { text: string }[] }) =>
      'h:' + level.words.map((w) => w.text).join('+'),
  ),
  validateLevel: vi.fn(() => []),
}));

const mockGenerateNext = vi.mocked(generateNext);
const mockContentHash = vi.mocked(contentHash);
const mockValidateLevel = vi.mocked(validateLevel);

// ---------------------------------------------------------------------------
// Собственные фикстуры
// ---------------------------------------------------------------------------

const SEED = '42';
const DICT_VERSION = 'test-dict-v1';

function makeLevel(spec: {
  id: string;
  letters: string;
  grid: { width: number; height: number };
  words: { text: string; direction: 'across' | 'down'; x: number; y: number }[];
  source?: 'starter' | 'generated' | 'fallback';
}): Level {
  const tiles = [...spec.letters].map((letter, index) => ({ index, letter }));
  const words = spec.words.map((w) => ({
    wordId: w.text,
    text: w.text,
    direction: w.direction,
    cells: [...w.text].map((_, i) =>
      w.direction === 'across' ? { x: w.x + i, y: w.y } : { x: w.x, y: w.y + i },
    ),
  }));
  return {
    formatVersion: 1,
    levelId: spec.id,
    grid: spec.grid,
    tiles,
    words,
    provenance: {
      source: spec.source ?? 'starter',
      generatorVersion: 1,
      dictionaryVersion: DICT_VERSION,
      seed: SEED,
    },
  };
}

// Стартовый 1: сад (across) и ад (down), пересечение в (1,0) = 'а'.
const starterA = makeLevel({
  id: 'lv1-h:сад+ад',
  letters: 'сад',
  grid: { width: 3, height: 3 },
  words: [
    { text: 'сад', direction: 'across', x: 0, y: 0 },
    { text: 'ад', direction: 'down', x: 1, y: 0 },
  ],
});
// Стартовый 2: кот (across) и ток (down), пересечение в (2,0) = 'т'.
const starterB = makeLevel({
  id: 'lv2-h:кот+ток',
  letters: 'кот',
  grid: { width: 3, height: 3 },
  words: [
    { text: 'кот', direction: 'across', x: 0, y: 0 },
    { text: 'ток', direction: 'down', x: 2, y: 0 },
  ],
});
// Стартовый 3: одно слово дом — завершение первым же ответом.
const starterC = makeLevel({
  id: 'lv3-h:дом',
  letters: 'дом',
  grid: { width: 3, height: 1 },
  words: [{ text: 'дом', direction: 'across', x: 0, y: 0 }],
});
//Generated: лес (across) и сел (down), пересечение (2,0) = 'с'.
const generatedLevel = makeLevel({
  id: 'lv4-h:лес+сел',
  letters: 'лес',
  grid: { width: 3, height: 3 },
  source: 'generated',
  words: [
    { text: 'лес', direction: 'across', x: 0, y: 0 },
    { text: 'сел', direction: 'down', x: 2, y: 0 },
  ],
});
const fallbackLevel = makeLevel({
  id: 'lv-fb-h:мак',
  letters: 'мак',
  grid: { width: 3, height: 1 },
  source: 'fallback',
  words: [{ text: 'мак', direction: 'across', x: 0, y: 0 }],
});
// Полное перекрытие: клетки ад ⊂ клеток сад → автооткрытие пересечением.
const overlapLevel = makeLevel({
  id: 'lv-o-h:сад+ад',
  letters: 'сад',
  grid: { width: 3, height: 1 },
  words: [
    { text: 'сад', direction: 'across', x: 0, y: 0 },
    { text: 'ад', direction: 'across', x: 1, y: 0 },
  ],
});
// Повторяющиеся буквы: о на индексах 0 и 3; окно (across) и око (down col 0).
const repeatLevel = makeLevel({
  id: 'lv-r-h:окно+око',
  letters: 'окно',
  grid: { width: 4, height: 3 },
  words: [
    { text: 'окно', direction: 'across', x: 0, y: 0 },
    { text: 'око', direction: 'down', x: 0, y: 0 },
  ],
});

const starters: readonly Level[] = [starterA, starterB, starterC];
const fallbacks: readonly Level[] = [fallbackLevel];

const dict: Dictionary = {
  version: DICT_VERSION,
  source: 'собственная тестовая фикстура',
  license: 'CC0-1.0',
  words: new Set([
    'сад', 'ад', 'кот', 'ток', 'дом', 'лес', 'сел', 'мак', 'окно', 'око',
  ]),
};

// Пользовательские правила: числа берутся из Rules, а не хардкодятся ядром.
const customRules: Rules = {
  ...RULES,
  rewards: { perWord: 7n, completion: 11n },
  initialResources: { coins: 100n, hints: 2n },
  limits: { ...RULES.limits, starterLevels: 2, historyLimit: 3 },
};

// ---------------------------------------------------------------------------
// Утилиты тестов
// ---------------------------------------------------------------------------

function apply(s: GameState, a: Action, rules: Rules = RULES) {
  return reduce(s, a, rules, dict, starters, fallbacks);
}

function fresh(rules: Rules = RULES, seed = SEED): GameState {
  return createNewGame(rules, seed, starters);
}

/** Индексы плиток для слова: жадный подбор неиспользованных плиток по буквам. */
function indicesFor(level: Level, text: string): number[] {
  const used = new Set<number>();
  const out: number[] = [];
  for (const ch of text) {
    const tile = level.tiles.find((t) => t.letter === ch && !used.has(t.index));
    if (!tile) throw new Error(`фикстура: нет плитки '${ch}' для '${text}'`);
    used.add(tile.index);
    out.push(tile.index);
  }
  return out;
}

/** Завершить уровень ответами за все слова (повторы/автооткрытия безвредны). */
function completeBySubmitting(s: GameState, rules: Rules = RULES): GameState {
  let cur = s;
  for (const w of cur.level.words) {
    cur = apply(cur, { type: 'submitAnswer', indices: indicesFor(cur.level, w.text) }, rules).state;
  }
  expect(cur.status).toBe('completed');
  return cur;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.freeze(value);
    for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v);
  }
  return value;
}

/** Инварианты I1–I7 (docs/contracts.md §6) после каждого перехода. */
function expectInvariants(s: GameState, rules: Rules): void {
  // I1: trayOrder — перестановка индексов плиток.
  expect([...s.trayOrder].sort((a, b) => a - b)).toEqual(
    s.level.tiles.map((t) => t.index),
  );
  // I2: revealedCells — уникальны, отсортированы, покрыты словами уровня.
  expect(s.revealedCells).toEqual([...new Set(s.revealedCells)].sort());
  const covered = new Set(s.level.words.flatMap((w) => w.cells.map(cellKey)));
  for (const key of s.revealedCells) expect(covered.has(key)).toBe(true);
  // I3: foundWords = ровно слова со всеми открытыми клетками.
  const revealed = new Set(s.revealedCells);
  const expectedFound = s.level.words
    .filter((w) => w.cells.every((c) => revealed.has(cellKey(c))))
    .map((w) => w.wordId)
    .sort();
  expect(Object.keys(s.foundWords).sort()).toEqual(expectedFound);
  for (const by of Object.values(s.foundWords)) {
    expect(['entered', 'revealed']).toContain(by);
  }
  // I4: completed ⇔ найдены все слова.
  expect(s.status === 'completed').toBe(
    Object.keys(s.foundWords).length === s.level.words.length,
  );
  // I5: балансы неотрицательны.
  expect(s.resources.coins >= 0n).toBe(true);
  expect(s.resources.hints >= 0n).toBe(true);
  // I6: номер уровня ≥ 1.
  expect(s.levelNumber >= 1n).toBe(true);
  // I7: история ограничена.
  expect(s.generator.history.length).toBeLessThanOrEqual(rules.limits.historyLimit);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockContentHash.mockImplementation(
    (level: Level) => 'h:' + level.words.map((w) => w.text).join('+'),
  );
  mockValidateLevel.mockReturnValue([]);
  // generateNext НЕ пишет history (владелец — ядро) и продвигает rngCursor.
  mockGenerateNext.mockImplementation(
    (gen: GeneratorState, _levelNumber: bigint, d: Dictionary) => ({
      level: generatedLevel,
      generator: { ...gen, rngCursor: gen.rngCursor + 1n, dictionaryVersion: d.version },
    }),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// createNewGame
// ---------------------------------------------------------------------------

describe('createNewGame', () => {
  it('начальное состояние по контракту', () => {
    const s = fresh();
    expect(s.levelNumber).toBe(1n);
    expect(s.status).toBe('playing');
    expect(s.level).toBe(starterA);
    expect(s.trayOrder).toEqual([0, 1, 2]);
    expect(s.foundWords).toEqual({});
    expect(s.revealedCells).toEqual([]);
    expect(s.resources).toEqual({ coins: 0n, hints: 3n });
    expect(s.generator).toEqual({
      algorithmVersion: 1,
      seed: SEED,
      rngCursor: 0n,
      dictionaryVersion: DICT_VERSION,
      history: ['h:сад+ад'],
    });
    expectInvariants(s, RULES);
  });

  it('начальные ресурсы берутся из Rules', () => {
    const s = fresh(customRules);
    expect(s.resources).toEqual({ coins: 100n, hints: 2n });
  });

  it('seed передаётся без изменений; генератор не вызывается (ленивость)', () => {
    const s = fresh(RULES, '18446744073709551615');
    expect(s.generator.seed).toBe('18446744073709551615');
    expect(mockGenerateNext).not.toHaveBeenCalled();
  });

  it('history первого уровня пишет ядро и ограничивает лимитом', () => {
    const s = fresh(customRules); // historyLimit 3
    expect(s.generator.history).toEqual(['h:сад+ад']);
    const zero: Rules = { ...RULES, limits: { ...RULES.limits, historyLimit: 0 } };
    expect(fresh(zero).generator.history).toEqual([]);
    const one: Rules = { ...RULES, limits: { ...RULES.limits, historyLimit: 1 } };
    expect(fresh(one).generator.history).toEqual(['h:сад+ад']);
  });

  it('контент валидируется: невалидный стартовый уровень — явный отказ', () => {
    mockValidateLevel.mockReturnValue(['bounds']);
    expect(() => fresh()).toThrow(/невалидный уровень/);
  });

  it('пустой список стартовых уровней — явный отказ', () => {
    expect(() => createNewGame(RULES, SEED, [])).toThrow(/стартовый уровень/);
  });
});

// ---------------------------------------------------------------------------
// Начисления: точные независимые +50 / +1
// ---------------------------------------------------------------------------

describe('grantCoins / grantHint', () => {
  it('два нажатия +50 дают +100, подсказки не меняются', () => {
    const s0 = fresh();
    const r1 = apply(s0, { type: 'grantCoins' });
    const r2 = apply(r1.state, { type: 'grantCoins' });
    expect(r2.state.resources.coins).toBe(100n);
    expect(r2.state.resources.hints).toBe(3n);
    expect(r2.result).toEqual({ kind: 'coinsGranted', amount: 50n, coins: 100n, hints: 3n });
  });

  it('десять нажатий +50 дают +500, подсказки не меняются', () => {
    let s = fresh();
    for (let i = 0; i < 10; i++) s = apply(s, { type: 'grantCoins' }).state;
    expect(s.resources.coins).toBe(500n);
    expect(s.resources.hints).toBe(3n);
  });

  it('два нажатия +1 дают +2, монеты не меняются', () => {
    const s0 = fresh();
    const r1 = apply(s0, { type: 'grantHint' });
    const r2 = apply(r1.state, { type: 'grantHint' });
    expect(r2.state.resources.hints).toBe(5n);
    expect(r2.state.resources.coins).toBe(0n);
    expect(r2.result).toEqual({ kind: 'hintGranted', amount: 1n, coins: 0n, hints: 5n });
  });

  it('десять нажатий +1 дают +10, монеты не меняются', () => {
    let s = fresh();
    for (let i = 0; i < 10; i++) s = apply(s, { type: 'grantHint' }).state;
    expect(s.resources.hints).toBe(13n);
    expect(s.resources.coins).toBe(0n);
  });

  it('независимость: результат содержит оба баланса; чередование точно', () => {
    const base = fresh();
    const c = apply(base, { type: 'grantCoins' });
    const h = apply(base, { type: 'grantHint' });
    expect(c.result.kind).toBe('coinsGranted');
    expect(h.result.kind).toBe('hintGranted');
    if (c.result.kind === 'coinsGranted') {
      expect(c.result.hints).toBe(base.resources.hints);
      expect(c.result.coins).toBe(base.resources.coins + 50n);
    }
    if (h.result.kind === 'hintGranted') {
      expect(h.result.coins).toBe(base.resources.coins);
      expect(h.result.hints).toBe(base.resources.hints + 1n);
    }
    let s = base;
    for (let i = 0; i < 5; i++) {
      s = apply(s, { type: 'grantCoins' }).state;
      s = apply(s, { type: 'grantHint' }).state;
    }
    expect(s.resources).toEqual({ coins: 250n, hints: 8n });
  });

  it('огромные числа: bigint без переполнения и потолков', () => {
    const base: GameState = {
      ...fresh(),
      resources: { coins: 10n ** 30n, hints: 2n ** 70n },
    };
    let s = base;
    for (let i = 0; i < 10; i++) s = apply(s, { type: 'grantCoins' }).state;
    expect(s.resources.coins).toBe(10n ** 30n + 500n);
    expect(s.resources.hints).toBe(2n ** 70n);
    for (let i = 0; i < 10; i++) s = apply(s, { type: 'grantHint' }).state;
    expect(s.resources.hints).toBe(2n ** 70n + 10n);
    expect(s.resources.coins).toBe(10n ** 30n + 500n);
  });

  it('граница безопасных целых: точность за пределами 2^53', () => {
    const base: GameState = {
      ...fresh(),
      resources: { coins: 2n ** 53n + 1n, hints: 2n ** 53n + 1n },
    };
    const c = apply(base, { type: 'grantCoins' }).state;
    const h = apply(base, { type: 'grantHint' }).state;
    expect(c.resources.coins).toBe(2n ** 53n + 51n);
    expect(h.resources.hints).toBe(2n ** 53n + 2n);
  });

  it('начисления работают на завершённом уровне и не трогают прогресс', () => {
    const done = completeBySubmitting(fresh());
    const s = apply(done, { type: 'grantCoins' }).state;
    expect(s.status).toBe('completed');
    expect(s.level).toBe(done.level);
    expect(s.generator).toBe(done.generator);
    expect(s.foundWords).toBe(done.foundWords);
    expect(s.resources.coins).toBe(done.resources.coins + 50n);
  });

  it('начисления не вызывают генератор и не меняют уровень', () => {
    const s0 = fresh();
    apply(s0, { type: 'grantCoins' });
    apply(s0, { type: 'grantHint' });
    expect(mockGenerateNext).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// submitAnswer
// ---------------------------------------------------------------------------

describe('submitAnswer: валидация', () => {
  it('порядок отказов: пустой → дубль → диапазон', () => {
    const s = fresh();
    expect(apply(s, { type: 'submitAnswer', indices: [] }).result)
      .toEqual({ kind: 'answerInvalid', reason: 'empty' });
    expect(apply(s, { type: 'submitAnswer', indices: [0, 0, 1] }).result)
      .toEqual({ kind: 'answerInvalid', reason: 'duplicate-index' });
    // Дубль проверяется раньше диапазона.
    expect(apply(s, { type: 'submitAnswer', indices: [9, 9] }).result)
      .toEqual({ kind: 'answerInvalid', reason: 'duplicate-index' });
    expect(apply(s, { type: 'submitAnswer', indices: [0, 9] }).result)
      .toEqual({ kind: 'answerInvalid', reason: 'index-out-of-range' });
    expect(apply(s, { type: 'submitAnswer', indices: [-1] }).result)
      .toEqual({ kind: 'answerInvalid', reason: 'index-out-of-range' });
    expect(apply(s, { type: 'submitAnswer', indices: [0.5, 1] }).result)
      .toEqual({ kind: 'answerInvalid', reason: 'index-out-of-range' });
  });

  it('отказы не меняют состояние (та же ссылка)', () => {
    const s = fresh();
    for (const indices of [[], [0, 0], [0, 9], [-1], [2, 1, 0], [0]]) {
      const r = apply(s, { type: 'submitAnswer', indices });
      expect(r.state).toBe(s);
    }
  });

  it('нецелевое слово: answerNotTarget с составленным текстом', () => {
    const s = fresh();
    expect(apply(s, { type: 'submitAnswer', indices: [2, 1, 0] }).result)
      .toEqual({ kind: 'answerNotTarget', text: 'дас' });
    expect(apply(s, { type: 'submitAnswer', indices: [0, 1] }).result)
      .toEqual({ kind: 'answerNotTarget', text: 'са' });
    // Короче wordMinLen — тоже не цель.
    expect(apply(s, { type: 'submitAnswer', indices: [0] }).result)
      .toEqual({ kind: 'answerNotTarget', text: 'с' });
  });
});

describe('submitAnswer: принятие и награды', () => {
  it('принятие открывает все клетки слова и платит perWord один раз', () => {
    const s0 = fresh();
    const r = apply(s0, { type: 'submitAnswer', indices: [0, 1, 2] });
    expect(r.result).toEqual({
      kind: 'answerAccepted',
      wordId: 'сад',
      revealed: ['0,0', '1,0', '2,0'],
      alsoOpenedWords: [],
      wordReward: 5n,
      completedNow: false,
      completionBonus: 0n,
      coins: 5n,
    });
    expect(r.state.foundWords).toEqual({ сад: 'entered' });
    expect(r.state.revealedCells).toEqual(['0,0', '1,0', '2,0']);
    expect(r.state.status).toBe('playing');
    expect(r.state.resources.hints).toBe(3n);
    expectInvariants(r.state, RULES);
  });

  it('повтор слова: answerAlreadyFound, ноль изменений и наград', () => {
    const s1 = apply(fresh(), { type: 'submitAnswer', indices: [0, 1, 2] }).state;
    const r = apply(s1, { type: 'submitAnswer', indices: [0, 1, 2] });
    expect(r.result).toEqual({ kind: 'answerAlreadyFound', wordId: 'сад' });
    expect(r.state).toBe(s1);
    expect(r.state.resources.coins).toBe(5n);
  });

  it('пересечение: общая клетка засчитывается обоим словам', () => {
    // сад открыт → (1,0) открыт и для ад; остаётся (1,1).
    const s1 = apply(fresh(), { type: 'submitAnswer', indices: [0, 1, 2] }).state;
    expect(s1.foundWords).toEqual({ сад: 'entered' });
    const r = apply(s1, { type: 'submitAnswer', indices: [1, 2] }); // ад
    expect(r.result.kind).toBe('answerAccepted');
    if (r.result.kind === 'answerAccepted') {
      expect(r.result.completedNow).toBe(true);
      expect(r.result.completionBonus).toBe(25n);
      expect(r.result.coins).toBe(35n);
    }
    expect(r.state.revealedCells).toEqual(['0,0', '1,0', '1,1', '2,0']);
    expect(r.state.status).toBe('completed');
    expectInvariants(r.state, RULES);
  });

  it('автооткрытие пересечением: revealed без perWord, завершение в том же переходе', () => {
    const s0 = createNewGame(RULES, SEED, [overlapLevel]);
    const r = apply(s0, { type: 'submitAnswer', indices: [0, 1, 2] }); // сад
    expect(r.result).toEqual({
      kind: 'answerAccepted',
      wordId: 'сад',
      revealed: ['0,0', '1,0', '2,0'],
      alsoOpenedWords: ['ад'],
      wordReward: 5n,
      completedNow: true,
      completionBonus: 25n,
      coins: 30n, // 5 за entered + 25 бонус; за revealed ад — 0
    });
    expect(r.state.foundWords).toEqual({ сад: 'entered', ад: 'revealed' });
    expect(r.state.status).toBe('completed');
    expectInvariants(r.state, RULES);
  });

  it('ответ за слово, открытое подсказкой/пересечением: уже найдено, без награды', () => {
    const s0 = createNewGame(RULES, SEED, [overlapLevel]);
    const done = apply(s0, { type: 'submitAnswer', indices: [0, 1, 2] }).state;
    const r = apply(done, { type: 'submitAnswer', indices: [1, 2] }); // ад revealed
    expect(r.result).toEqual({ kind: 'answerAlreadyFound', wordId: 'ад' });
    expect(r.state).toBe(done);
    expect(r.state.resources.coins).toBe(30n);
  });

  it('бонус завершения ровно один раз: повторные события после завершения без выплат', () => {
    const done = completeBySubmitting(fresh());
    expect(done.resources.coins).toBe(35n);
    let s = done;
    for (let i = 0; i < 3; i++) {
      s = apply(s, { type: 'submitAnswer', indices: [0, 1, 2] }).state;
      s = apply(s, { type: 'submitAnswer', indices: [1, 2] }).state;
      s = apply(s, { type: 'useHint' }).state;
    }
    expect(s).toBe(done);
    expect(s.resources.coins).toBe(35n);
    expect(s.status).toBe('completed');
  });

  it('награды берутся из Rules (perWord/completion не хардкодятся)', () => {
    const s0 = fresh(customRules);
    const r1 = apply(s0, { type: 'submitAnswer', indices: [0, 1, 2] }, customRules);
    if (r1.result.kind === 'answerAccepted') {
      expect(r1.result.wordReward).toBe(7n);
      expect(r1.result.coins).toBe(107n);
    }
    const r2 = apply(r1.state, { type: 'submitAnswer', indices: [1, 2] }, customRules);
    if (r2.result.kind === 'answerAccepted') {
      expect(r2.result.completionBonus).toBe(11n);
      expect(r2.result.coins).toBe(125n); // 100 + 7 + 7 + 11
    }
  });

  it('completedNow ⇔ completionBonus > 0 на каждом шаге', () => {
    let s = fresh();
    const steps: Action[] = [
      { type: 'submitAnswer', indices: [0, 1, 2] },
      { type: 'useHint' },
      { type: 'submitAnswer', indices: [1, 2] },
    ];
    for (const a of steps) {
      const r = apply(s, a);
      if (r.result.kind === 'answerAccepted' || r.result.kind === 'hintApplied') {
        expect(r.result.completionBonus > 0n).toBe(r.result.completedNow);
      }
      s = r.state;
    }
  });
});

describe('submitAnswer: повторяющиеся буквы', () => {
  const repeatFresh = () => createNewGame(RULES, SEED, [repeatLevel]);

  it('разные индексы одинаковых букв допустимы', () => {
    const s0 = repeatFresh();
    const r1 = apply(s0, { type: 'submitAnswer', indices: [0, 1, 2, 3] }); // окно
    expect(r1.result.kind).toBe('answerAccepted');
    const r2 = apply(r1.state, { type: 'submitAnswer', indices: [0, 1, 3] }); // око
    expect(r2.result.kind).toBe('answerAccepted');
    if (r2.result.kind === 'answerAccepted') {
      expect(r2.result.completedNow).toBe(true);
      expect(r2.result.coins).toBe(35n);
    }
    expectInvariants(r2.state, RULES);
  });

  it('око можно составить другими индексами той же буквы', () => {
    const r = apply(repeatFresh(), { type: 'submitAnswer', indices: [3, 1, 0] });
    expect(r.result.kind).toBe('answerAccepted');
    if (r.result.kind === 'answerAccepted') expect(r.result.wordId).toBe('око');
  });

  it('один индекс дважды запрещён даже для одинаковых букв', () => {
    const s = repeatFresh();
    expect(apply(s, { type: 'submitAnswer', indices: [0, 1, 0] }).result)
      .toEqual({ kind: 'answerInvalid', reason: 'duplicate-index' });
    expect(apply(s, { type: 'submitAnswer', indices: [0, 1, 2, 0] }).result)
      .toEqual({ kind: 'answerInvalid', reason: 'duplicate-index' });
  });

  it('повтор уже найденного слова другими индексами — без награды', () => {
    const s1 = apply(repeatFresh(), { type: 'submitAnswer', indices: [3, 1, 0] }).state;
    const r = apply(s1, { type: 'submitAnswer', indices: [0, 1, 3] });
    expect(r.result).toEqual({ kind: 'answerAlreadyFound', wordId: 'око' });
    expect(r.state).toBe(s1);
  });
});

// ---------------------------------------------------------------------------
// useHint
// ---------------------------------------------------------------------------

describe('useHint', () => {
  it('нулевой запас: hintNoStock, списания нет', () => {
    const s: GameState = { ...fresh(), resources: { coins: 0n, hints: 0n } };
    const r = apply(s, { type: 'useHint' });
    expect(r.result).toEqual({ kind: 'hintNoStock' });
    expect(r.state).toBe(s);
  });

  it('завершённый уровень: hintNoTarget, списания нет даже с запасом', () => {
    const done = completeBySubmitting(fresh());
    const r = apply(done, { type: 'useHint' });
    expect(r.result).toEqual({ kind: 'hintNoTarget' });
    expect(r.state).toBe(done);
    expect(r.state.resources.hints).toBe(3n);
  });

  it('приоритет: нулевой запас на завершённом уровне → hintNoStock', () => {
    const done: GameState = {
      ...completeBySubmitting(fresh()),
      resources: { coins: 35n, hints: 0n },
    };
    expect(apply(done, { type: 'useHint' }).result).toEqual({ kind: 'hintNoStock' });
  });

  it('D4: детерминированная цель — первое ненайденное слово, первая скрытая клетка', () => {
    let s = fresh();
    const expected = ['0,0', '1,0', '2,0']; // сад: все клетки по порядку
    for (let i = 0; i < 3; i++) {
      const r = apply(s, { type: 'useHint' });
      expect(r.result.kind).toBe('hintApplied');
      if (r.result.kind === 'hintApplied') {
        expect(r.result.cell).toBe(expected[i]);
        expect(r.result.hintsLeft).toBe(3n - BigInt(i + 1));
        expect(r.result.coins).toBe(0n); // revealed-слова не платят perWord
        expect(r.result.completedNow).toBe(false);
        expect(r.result.completionBonus).toBe(0n);
        expect(r.result.openedWords).toEqual(i === 2 ? ['сад'] : []);
      }
      s = r.state;
      expectInvariants(s, RULES);
    }
    expect(s.foundWords).toEqual({ сад: 'revealed' });
    expect(s.status).toBe('playing'); // ад ещё не открыт: (1,1) скрыта
    expect(s.resources.hints).toBe(0n);
    expect(apply(s, { type: 'useHint' }).result).toEqual({ kind: 'hintNoStock' });
  });

  it('атомарность: ровно одна клетка и ровно -1 подсказка за переход', () => {
    const s0 = fresh();
    const r = apply(s0, { type: 'useHint' });
    expect(r.state.revealedCells).toEqual(['0,0']);
    expect(r.state.resources.hints).toBe(s0.resources.hints - 1n);
    expect(r.state.resources.coins).toBe(s0.resources.coins);
    expect(r.state.foundWords).toEqual({});
  });

  it('подсказка завершает уровень: бонус один раз в том же переходе, без perWord', () => {
    let s = fresh();
    for (let i = 0; i < 3; i++) s = apply(s, { type: 'useHint' }).state; // сад revealed
    s = apply(s, { type: 'grantHint' }).state;
    const r = apply(s, { type: 'useHint' }); // (1,1) → ад revealed → completed
    expect(r.result).toEqual({
      kind: 'hintApplied',
      cell: '1,1',
      hintsLeft: 0n,
      openedWords: ['ад'],
      completedNow: true,
      completionBonus: 25n,
      coins: 25n,
    });
    expect(r.state.status).toBe('completed');
    expect(r.state.foundWords).toEqual({ сад: 'revealed', ад: 'revealed' });
    // Повторная обработка завершения не платит: запас 0 → hintNoStock (приоритет),
    // с запасом → hintNoTarget; оба отказа без списания и без изменения состояния.
    const noStock = apply(r.state, { type: 'useHint' });
    expect(noStock.result).toEqual({ kind: 'hintNoStock' });
    expect(noStock.state).toBe(r.state);
    const withStock = apply(r.state, { type: 'grantHint' }).state;
    const again = apply(withStock, { type: 'useHint' });
    expect(again.result).toEqual({ kind: 'hintNoTarget' });
    expect(again.state).toBe(withStock);
    expect(again.state.resources.coins).toBe(25n);
    expectInvariants(r.state, RULES);
  });

  it('пересечения: одна открытая клетка засчитывается всем покрывающим словам', () => {
    const s0 = createNewGame(RULES, SEED, [overlapLevel]);
    let s = s0;
    const cells: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = apply(s, { type: 'useHint' });
      if (r.result.kind !== 'hintApplied') throw new Error('ожидался hintApplied');
      cells.push(r.result.cell);
      if (i < 2) expect(r.result.openedWords).toEqual([]);
      else expect(r.result.openedWords).toEqual(['сад', 'ад']); // порядок level.words
      s = r.state;
    }
    expect(cells).toEqual(['0,0', '1,0', '2,0']);
    expect(s.status).toBe('completed');
    expect(s.resources.coins).toBe(25n); // только бонус, perWord не платится
    expect(s.resources.hints).toBe(0n);
    expectInvariants(s, RULES);
  });

  it('клетка, открытая подсказкой, помогает слову, введённому позже', () => {
    let s = fresh();
    s = apply(s, { type: 'useHint' }).state; // (0,0)
    s = apply(s, { type: 'useHint' }).state; // (1,0) — общая с ад
    const r = apply(s, { type: 'submitAnswer', indices: [1, 2] }); // ад: не хватает только (1,1)
    expect(r.result.kind).toBe('answerAccepted');
    if (r.result.kind === 'answerAccepted') {
      expect(r.result.completedNow).toBe(false); // сад ещё не найден: (2,0) скрыта
      expect(r.result.coins).toBe(5n);
    }
    expectInvariants(r.state, RULES);
  });

  it('детерминизм: одинаковое состояние даёт одинаковую цель и результат', () => {
    const s0 = fresh();
    const a = apply(structuredClone(s0), { type: 'useHint' });
    const b = apply(structuredClone(s0), { type: 'useHint' });
    expect(a.result).toEqual(b.result);
    expect(a.state).toEqual(b.state);
  });

  it('бонус завершения через подсказку берётся из Rules', () => {
    const s0 = createNewGame(customRules, SEED, [starterC]); // одно слово дом
    // customRules.hints = 2n, а клеток 3: добавляем запас отдельным начислением.
    let s = apply(s0, { type: 'grantHint' }, customRules).state;
    for (let i = 0; i < 3; i++) {
      const r = apply(s, { type: 'useHint' }, customRules);
      s = r.state;
      if (i === 2) {
        expect(r.result.kind).toBe('hintApplied');
        if (r.result.kind === 'hintApplied') {
          expect(r.result.completedNow).toBe(true);
          expect(r.result.completionBonus).toBe(11n);
          expect(r.result.coins).toBe(111n); // 100 начальных + 11
        }
      }
    }
    expect(s.status).toBe('completed');
  });
});

// ---------------------------------------------------------------------------
// shuffleTray
// ---------------------------------------------------------------------------

describe('shuffleTray', () => {
  it('валидная перестановка меняет только trayOrder', () => {
    const s0 = fresh();
    const r = apply(s0, { type: 'shuffleTray', order: [2, 0, 1] });
    expect(r.result).toEqual({ kind: 'trayShuffled', order: [2, 0, 1] });
    expect(r.state.trayOrder).toEqual([2, 0, 1]);
    expect(r.state.level).toBe(s0.level);
    expect(r.state.foundWords).toBe(s0.foundWords);
    expect(r.state.revealedCells).toBe(s0.revealedCells);
    expect(r.state.resources).toBe(s0.resources);
    expect(r.state.generator).toBe(s0.generator);
    expectInvariants(r.state, RULES);
  });

  it('состав букв неизменен: мультимножество через trayOrder совпадает', () => {
    const s0 = fresh();
    const r = apply(s0, { type: 'shuffleTray', order: [1, 2, 0] });
    const letters = r.state.trayOrder.map((i) => r.state.level.tiles[i].letter).sort();
    expect(letters).toEqual(s0.level.tiles.map((t) => t.letter).sort());
  });

  it('индексы — ID плиток, не позиции круга: ответ после shuffle работает', () => {
    const s0 = apply(fresh(), { type: 'shuffleTray', order: [2, 0, 1] }).state;
    const r = apply(s0, { type: 'submitAnswer', indices: [0, 1, 2] }); // сад
    expect(r.result.kind).toBe('answerAccepted');
  });

  it('тождественный порядок допустим', () => {
    const r = apply(fresh(), { type: 'shuffleTray', order: [0, 1, 2] });
    expect(r.result.kind).toBe('trayShuffled');
  });

  it('невалидный order: shuffleInvalid, та же ссылка', () => {
    const s = fresh();
    const bad: number[][] = [
      [0, 1],          // длина
      [],              // длина
      [0, 1, 1],       // дубль
      [0, 1, 3],       // диапазон
      [-1, 0, 1],      // диапазон
      [0, 1, 2.5],     // не целое
    ];
    for (const order of bad) {
      const r = apply(s, { type: 'shuffleTray', order });
      expect(r.result).toEqual({ kind: 'shuffleInvalid' });
      expect(r.state).toBe(s);
    }
  });

  it('shuffle на завершённом уровне допустим и не меняет статус', () => {
    const done = completeBySubmitting(fresh());
    const r = apply(done, { type: 'shuffleTray', order: [2, 1, 0] });
    expect(r.result.kind).toBe('trayShuffled');
    expect(r.state.status).toBe('completed');
  });
});

// ---------------------------------------------------------------------------
// advanceLevel
// ---------------------------------------------------------------------------

describe('advanceLevel', () => {
  it('незавершённый уровень: advanceNotCompleted, та же ссылка', () => {
    const s = fresh();
    const r = apply(s, { type: 'advanceLevel' });
    expect(r.result).toEqual({ kind: 'advanceNotCompleted' });
    expect(r.state).toBe(s);
    expect(mockGenerateNext).not.toHaveBeenCalled();
  });

  it('переход на стартовый уровень 2: сброс прогресса, перенос ресурсов, history пишет ядро', () => {
    const done = completeBySubmitting(fresh());
    const r = apply(done, { type: 'advanceLevel' });
    expect(r.result).toEqual({
      kind: 'advanced',
      levelNumber: 2n,
      levelId: starterB.levelId,
      source: 'starter',
    });
    const s = r.state;
    expect(s.levelNumber).toBe(2n);
    expect(s.level).toBe(starterB);
    expect(s.status).toBe('playing');
    expect(s.trayOrder).toEqual([0, 1, 2]);
    expect(s.foundWords).toEqual({});
    expect(s.revealedCells).toEqual([]);
    expect(s.resources).toEqual(done.resources);
    expect(s.generator.history).toEqual(['h:сад+ад', 'h:кот+ток']);
    expect(s.generator.rngCursor).toBe(0n); // стартовый путь не двигает PRNG
    expect(mockGenerateNext).not.toHaveBeenCalled();
    expectInvariants(s, RULES);
  });

  it('двойное нажатие без завершения: второй отказ', () => {
    const done = completeBySubmitting(fresh());
    const s1 = apply(done, { type: 'advanceLevel' }).state;
    const r2 = apply(s1, { type: 'advanceLevel' });
    expect(r2.result).toEqual({ kind: 'advanceNotCompleted' });
    expect(r2.state).toBe(s1);
  });

  it('цепочка стартовых уровней, затем generateNext с точными аргументами', () => {
    let s = completeBySubmitting(fresh());
    s = apply(s, { type: 'advanceLevel' }).state; // 2: starterB
    expect(s.level).toBe(starterB);
    s = completeBySubmitting(s);
    s = apply(s, { type: 'advanceLevel' }).state; // 3: starterC
    expect(s.level).toBe(starterC);
    expect(s.levelNumber).toBe(3n);
    s = completeBySubmitting(s);
    const genBefore: GeneratorState = s.generator;
    const r = apply(s, { type: 'advanceLevel' }); // 4: generated
    expect(mockGenerateNext).toHaveBeenCalledTimes(1);
    expect(mockGenerateNext).toHaveBeenCalledWith(genBefore, 4n, dict, RULES, fallbacks);
    expect(r.result).toEqual({
      kind: 'advanced',
      levelNumber: 4n,
      levelId: generatedLevel.levelId,
      source: 'generated',
    });
    expect(r.state.level).toBe(generatedLevel);
    expect(r.state.generator.rngCursor).toBe(genBefore.rngCursor + 1n);
    expect(r.state.generator.history).toEqual([
      'h:сад+ад', 'h:кот+ток', 'h:дом', 'h:лес+сел',
    ]);
    expect(r.state.generator.dictionaryVersion).toBe(DICT_VERSION);
    expectInvariants(r.state, RULES);
  });

  it('generateNext не пишет history: ядро добавляет ровно один раз для любого источника', () => {
    let s = completeBySubmitting(fresh());
    for (let i = 0; i < 4; i++) {
      const before = s.generator.history.length;
      s = apply(s, { type: 'advanceLevel' }).state;
      expect(s.generator.history.length).toBe(before + 1);
      s = completeBySubmitting(s);
    }
    // 4 перехода: starter, starter, generated, generated.
    expect(s.levelNumber).toBe(5n);
    expect(s.generator.history).toEqual([
      'h:сад+ад', 'h:кот+ток', 'h:дом', 'h:лес+сел', 'h:лес+сел',
    ]);
  });

  it('fallback-источник: advanced.source = fallback, history обновляется', () => {
    mockGenerateNext.mockImplementation((gen: GeneratorState) => ({
      level: fallbackLevel,
      generator: { ...gen, rngCursor: gen.rngCursor + 1n },
    }));
    let s = completeBySubmitting(fresh());
    s = apply(s, { type: 'advanceLevel' }).state; // 2
    s = completeBySubmitting(s);
    s = apply(s, { type: 'advanceLevel' }).state; // 3
    s = completeBySubmitting(s);
    const r = apply(s, { type: 'advanceLevel' }); // 4 → fallback
    expect(r.result.kind).toBe('advanced');
    if (r.result.kind === 'advanced') expect(r.result.source).toBe('fallback');
    expect(r.state.level).toBe(fallbackLevel);
    expect(r.state.generator.history.at(-1)).toBe('h:мак');
    expectInvariants(r.state, RULES);
  });

  it('history ограничена historyLimit: кольцо, новые в конце', () => {
    // customRules: starterLevels 2, historyLimit 3.
    let s = completeBySubmitting(fresh(customRules), customRules);
    expect(s.generator.history).toEqual(['h:сад+ад']);
    s = apply(s, { type: 'advanceLevel' }, customRules).state; // starterB
    expect(s.generator.history).toEqual(['h:сад+ад', 'h:кот+ток']);
    s = completeBySubmitting(s, customRules);
    s = apply(s, { type: 'advanceLevel' }, customRules).state; // generated
    expect(s.generator.history).toEqual(['h:сад+ад', 'h:кот+ток', 'h:лес+сел']);
    s = completeBySubmitting(s, customRules);
    mockGenerateNext.mockImplementation((gen: GeneratorState) => ({
      level: fallbackLevel,
      generator: { ...gen, rngCursor: gen.rngCursor + 1n },
    }));
    s = apply(s, { type: 'advanceLevel' }, customRules).state; // fallback
    expect(s.generator.history).toEqual(['h:кот+ток', 'h:лес+сел', 'h:мак']);
    expect(s.generator.history.length).toBe(3);
    expectInvariants(s, customRules);
  });

  it('historyLimit 0: история пуста и не растёт', () => {
    const zero: Rules = { ...RULES, limits: { ...RULES.limits, historyLimit: 0 } };
    let s = completeBySubmitting(fresh(zero), zero);
    s = apply(s, { type: 'advanceLevel' }, zero).state;
    expect(s.generator.history).toEqual([]);
    expectInvariants(s, zero);
  });

  it('ресурсы переносятся точно, включая огромные bigint; это не наградная операция', () => {
    const rich: GameState = {
      ...fresh(),
      resources: { coins: 10n ** 40n, hints: 2n ** 80n },
    };
    const done = completeBySubmitting(rich);
    const coinsAfterCompletion = done.resources.coins;
    const r = apply(done, { type: 'advanceLevel' });
    expect(r.state.resources).toEqual({
      coins: coinsAfterCompletion,
      hints: 2n ** 80n,
    });
    expect(r.state.resources).toBe(done.resources);
  });

  it('trayOrder сбрасывается в тождественный даже после shuffle', () => {
    let s = apply(fresh(), { type: 'shuffleTray', order: [2, 0, 1] }).state;
    s = completeBySubmitting(s);
    const r = apply(s, { type: 'advanceLevel' });
    expect(r.state.trayOrder).toEqual([0, 1, 2]);
  });

  it('нет последнего уровня: bigint-номер за пределами 2^53 точен', () => {
    const done: GameState = {
      ...completeBySubmitting(fresh()),
      levelNumber: 2n ** 53n + 12345n,
    };
    const r = apply(done, { type: 'advanceLevel' });
    expect(r.state.levelNumber).toBe(2n ** 53n + 12346n);
    if (r.result.kind === 'advanced') {
      expect(r.result.levelNumber).toBe(2n ** 53n + 12346n);
    }
    expect(mockGenerateNext).toHaveBeenCalledWith(
      done.generator, 2n ** 53n + 12346n, dict, RULES, fallbacks,
    );
  });

  it('двойное завершение+переход = ровно два уровня вперёд', () => {
    let s = completeBySubmitting(fresh());
    s = apply(s, { type: 'advanceLevel' }).state;
    s = completeBySubmitting(s);
    s = apply(s, { type: 'advanceLevel' }).state;
    expect(s.levelNumber).toBe(3n);
    expect(s.level).toBe(starterC);
  });

  it('уровень валидируется; невалидный контент — явный отказ (защита контракта)', () => {
    const done = completeBySubmitting(fresh());
    expect(apply(done, { type: 'advanceLevel' }).result.kind).toBe('advanced');
    expect(mockValidateLevel).toHaveBeenCalledWith(starterB, RULES);
    mockValidateLevel.mockReturnValue(['intersection-conflict']);
    expect(() => apply(done, { type: 'advanceLevel' })).toThrow(/невалидный уровень/);
  });

  it('защита: starterLevels больше фактических starters — переход через generateNext', () => {
    const twoStarters = [starterA, starterB];
    let s = createNewGame(RULES, SEED, twoStarters);
    s = completeBySubmitting(s);
    s = reduce(s, { type: 'advanceLevel' }, RULES, dict, twoStarters, fallbacks).state;
    expect(s.level).toBe(starterB);
    s = completeBySubmitting(s);
    const r = reduce(s, { type: 'advanceLevel' }, RULES, dict, twoStarters, fallbacks);
    expect(r.result.kind).toBe('advanced');
    expect(mockGenerateNext).toHaveBeenCalledTimes(1);
    expect(r.state.levelNumber).toBe(3n);
  });

  it('текущий уровень сохраняется полностью и не зависит от словаря при переходе', () => {
    const done = completeBySubmitting(fresh());
    const otherDict: Dictionary = { ...dict, version: 'test-dict-v2', words: new Set() };
    const r = reduce(done, { type: 'advanceLevel' }, RULES, otherDict, starters, fallbacks);
    expect(r.state.level).toBe(starterB); // стартовый путь не требует словаря
    expect(r.state.generator.dictionaryVersion).toBe('test-dict-v2');
  });
});

// ---------------------------------------------------------------------------
// Тотальность, чистота, детерминизм, инварианты
// ---------------------------------------------------------------------------

describe('тотальность и чистота', () => {
  it('неизвестное действие: unknownAction, та же ссылка', () => {
    const s = fresh();
    for (const bad of [
      { type: 'bogus' },
      { type: '' },
      null,
      undefined,
      42,
      'grantCoins',
    ]) {
      const r = apply(s, bad as unknown as Action);
      expect(r.result).toEqual({ kind: 'unknownAction' });
      expect(r.state).toBe(s);
    }
  });

  it('входное состояние не мутируется (deep-freeze + снапшот)', () => {
    const s0 = deepFreeze(fresh());
    const snapshot = structuredClone(s0);
    const actions: Action[] = [
      { type: 'grantCoins' },
      { type: 'grantHint' },
      { type: 'submitAnswer', indices: [0, 1, 2] },
      { type: 'submitAnswer', indices: [0, 1, 2] },
      { type: 'submitAnswer', indices: [9, 9] },
      { type: 'useHint' },
      { type: 'shuffleTray', order: [2, 0, 1] },
      { type: 'shuffleTray', order: [0, 1] },
      { type: 'advanceLevel' },
    ];
    let s: GameState = s0;
    for (const a of actions) {
      const r = reduce(s, a, RULES, dict, starters, fallbacks);
      expectInvariants(r.state, RULES);
      s = deepFreeze(r.state);
    }
    expect(s0).toEqual(snapshot);
  });

  it('успешные переходы не мутируют замороженное состояние', () => {
    const s0 = deepFreeze(fresh());
    const accepted = apply(s0, { type: 'submitAnswer', indices: [0, 1, 2] });
    const hinted = apply(deepFreeze(accepted.state), { type: 'useHint' });
    const shuffled = apply(deepFreeze(hinted.state), { type: 'shuffleTray', order: [1, 0, 2] });
    const granted = apply(deepFreeze(shuffled.state), { type: 'grantCoins' });
    // 5 (сад entered) + 25 (завершение через подсказку) + 50 (grant) = 80.
    expect(granted.state.resources.coins).toBe(80n);
    expect(s0.foundWords).toEqual({});
    expect(s0.revealedCells).toEqual([]);
    expect(s0.resources.coins).toBe(0n);
  });

  it('детерминизм: одинаковые входы дают одинаковые state и result', () => {
    const s0 = fresh();
    const a = apply(s0, { type: 'submitAnswer', indices: [0, 1, 2] });
    const b = apply(s0, { type: 'submitAnswer', indices: [0, 1, 2] });
    expect(a.state).toEqual(b.state);
    expect(a.result).toEqual(b.result);
  });

  it('ядро не использует Math.random, Date.now и fetch', () => {
    const randomSpy = vi.spyOn(Math, 'random');
    const nowSpy = vi.spyOn(Date, 'now');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    let s = fresh();
    s = apply(s, { type: 'grantCoins' }).state;
    s = apply(s, { type: 'grantHint' }).state;
    s = apply(s, { type: 'submitAnswer', indices: [0, 1, 2] }).state;
    s = apply(s, { type: 'useHint' }).state;
    s = apply(s, { type: 'shuffleTray', order: [2, 1, 0] }).state;
    s = completeBySubmitting(s);
    s = apply(s, { type: 'advanceLevel' }).state;
    s = completeBySubmitting(s);
    s = apply(s, { type: 'advanceLevel' }).state;
    expect(randomSpy).not.toHaveBeenCalled();
    expect(nowSpy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    randomSpy.mockRestore();
    nowSpy.mockRestore();
    fetchSpy.mockRestore();
  });

  it('ленивая генерация: игровые действия не вызывают generateNext', () => {
    let s = fresh();
    s = apply(s, { type: 'grantCoins' }).state;
    s = apply(s, { type: 'submitAnswer', indices: [0, 1, 2] }).state;
    s = apply(s, { type: 'useHint' }).state;
    s = apply(s, { type: 'shuffleTray', order: [1, 2, 0] }).state;
    expect(mockGenerateNext).not.toHaveBeenCalled();
  });

  it('сквозной прогон: инварианты I1–I7 после каждого перехода', () => {
    let s = fresh();
    expectInvariants(s, RULES);
    const script: Action[] = [
      { type: 'grantCoins' },
      { type: 'grantCoins' },
      { type: 'grantHint' },
      { type: 'shuffleTray', order: [2, 0, 1] },
      { type: 'submitAnswer', indices: [0, 1, 2] }, // сад
      { type: 'submitAnswer', indices: [0, 1, 2] }, // повтор
      { type: 'useHint' },                          // (1,1) → ад → completed
      { type: 'useHint' },                          // hintNoTarget
      { type: 'advanceLevel' },                     // 2
      { type: 'submitAnswer', indices: [0, 1, 2] }, // кот
      { type: 'useHint' },
      { type: 'useHint' },
      { type: 'useHint' },
      { type: 'submitAnswer', indices: [2, 1, 0] }, // ток (или уже найден)
      { type: 'advanceLevel' },                     // 3
      { type: 'submitAnswer', indices: [0, 1, 2] }, // дом → completed
      { type: 'advanceLevel' },                     // 4 generated
      { type: 'grantHint' },
      { type: 'useHint' },
      { type: 'submitAnswer', indices: [0, 1, 2] }, // лес
      { type: 'submitAnswer', indices: [2, 1, 0] }, // сел → completed
      { type: 'advanceLevel' },                     // 5 generated
    ];
    for (const a of script) {
      const r = apply(s, a);
      expectInvariants(r.state, RULES);
      s = r.state;
    }
    expect(s.levelNumber).toBe(5n);
    expect(s.resources.coins).toBeGreaterThan(0n);
    expect(s.generator.history.length).toBeLessThanOrEqual(RULES.limits.historyLimit);
  });
});
