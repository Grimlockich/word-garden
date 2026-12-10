import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameState, Level, Rules } from '../src/contracts';
import { RULES } from '../src/rules';
import {
  serializeSave,
  parseSave,
  createStorageAdapter,
  migrateGenerator,
  STORAGE_KEY,
  GENERATOR_ALGORITHM_VERSION,
  MAX_RAW_LENGTH,
  MAX_METADATA_LENGTH,
} from '../src/storage/index';

// The generator is a parallel task; its validateLevel is mocked here. The mock
// resolves once src/generator/index exists (no config needed then). For running
// before it lands, an out-of-repo config redirects the import to a stub.
const { validateLevelMock } = vi.hoisted(() => ({ validateLevelMock: vi.fn() }));
vi.mock('../src/generator/index', () => ({ validateLevel: validateLevelMock }));

// The real generator validator, loaded once for the integration block below.
let realValidateLevel: ((level: unknown, rules: Rules) => string[]) | null = null;
beforeAll(async () => {
  const actual = await vi.importActual<typeof import('../src/generator/index')>(
    '../src/generator/index',
  );
  realValidateLevel = actual.validateLevel;
});

const SAVED_AT = '2026-01-01T00:00:00.000Z';
const DICT = 'dict-v1';
const UINT64_MAX_STR = '18446744073709551615';

// A genuinely valid small level with a crossing at (2,0)=д, so reveal/found
// logic is exercised across intersecting words. Letters: с,а,д,д,о,м.
function makeLevel(): Level {
  return {
    formatVersion: 1,
    levelId: 'lv1-abcd1234',
    grid: { width: 3, height: 3 },
    tiles: [
      { index: 0, letter: 'с' },
      { index: 1, letter: 'а' },
      { index: 2, letter: 'д' },
      { index: 3, letter: 'д' },
      { index: 4, letter: 'о' },
      { index: 5, letter: 'м' },
    ],
    words: [
      { wordId: 'сад', text: 'сад', direction: 'across', cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }] },
      { wordId: 'дом', text: 'дом', direction: 'down', cells: [{ x: 2, y: 0 }, { x: 2, y: 1 }, { x: 2, y: 2 }] },
    ],
    provenance: { source: 'starter', generatorVersion: 1, dictionaryVersion: DICT, seed: '12345' },
  };
}

// Mid-level playing state: "сад" entered, its cells revealed, tray shuffled.
function baseState(): GameState {
  return {
    levelNumber: 1n,
    status: 'playing',
    level: makeLevel(),
    trayOrder: [2, 0, 1, 4, 3, 5],
    foundWords: { сад: 'entered' },
    revealedCells: ['0,0', '1,0', '2,0'],
    resources: { coins: 5n, hints: 3n },
    generator: { algorithmVersion: 1, seed: '12345', rngCursor: 0n, dictionaryVersion: DICT, history: ['abcd1234'] },
  };
}

function completedState(): GameState {
  const s = baseState();
  s.revealedCells = ['0,0', '1,0', '2,0', '2,1', '2,2'];
  s.foundWords = { сад: 'entered', дом: 'revealed' };
  s.status = 'completed';
  s.resources = { coins: 30n, hints: 3n };
  return s;
}

// Build an invalid/edge envelope by mutating the valid serialized document.
function mutateSave(fn: (env: Record<string, any>) => void): string {
  const env = JSON.parse(serializeSave(baseState(), RULES, SAVED_AT));
  fn(env);
  return JSON.stringify(env);
}

function makeStorage(initial?: string) {
  const store = new Map<string, string>();
  if (initial !== undefined) store.set(STORAGE_KEY, initial);
  const getItem = vi.fn((k: string) => (store.has(k) ? (store.get(k) as string) : null));
  const setItem = vi.fn((k: string, v: string) => {
    store.set(k, v);
  });
  const storage = {
    getItem,
    setItem,
    removeItem: vi.fn((k: string) => {
      store.delete(k);
    }),
    clear: vi.fn(() => store.clear()),
    key: vi.fn((i: number) => [...store.keys()][i] ?? null),
    get length() {
      return store.size;
    },
  };
  return { storage: storage as unknown as Storage, getItem, setItem, store };
}

function namedError(name: string, code: number, message: string): Error {
  const e = new Error(message);
  (e as Error & { name: string; code: number }).name = name;
  (e as Error & { name: string; code: number }).code = code;
  return e;
}

beforeEach(() => {
  validateLevelMock.mockReset();
  validateLevelMock.mockReturnValue([]); // level valid by default
});

describe('serializeSave / parseSave roundtrip', () => {
  it('roundtrips a playing state exactly', () => {
    const s = baseState();
    const res = parseSave(serializeSave(s, RULES, SAVED_AT));
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.state).toEqual(s);
  });

  it('roundtrips a completed state exactly', () => {
    const s = completedState();
    const res = parseSave(serializeSave(s, RULES, SAVED_AT));
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.state).toEqual(s);
  });

  it('roundtrips huge bigints without precision loss', () => {
    const s = baseState();
    s.levelNumber = 10n ** 30n;
    s.resources = { coins: 2n ** 100n, hints: 10n ** 25n };
    s.generator.rngCursor = 2n ** 70n;
    s.generator.seed = UINT64_MAX_STR;
    s.level.provenance.seed = UINT64_MAX_STR;
    const raw = serializeSave(s, RULES, SAVED_AT);
    const res = parseSave(raw);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.state.levelNumber).toBe(10n ** 30n);
      expect(res.state.resources.coins).toBe(2n ** 100n);
      expect(res.state.resources.hints).toBe(10n ** 25n);
      expect(res.state.generator.rngCursor).toBe(2n ** 70n);
      expect(res.state).toEqual(s);
    }
  });

  it('persists bigints as canonical decimal strings, not JSON numbers', () => {
    const s = baseState();
    s.resources.coins = 2n ** 100n;
    const env = JSON.parse(serializeSave(s, RULES, SAVED_AT));
    expect(typeof env.state.resources.coins).toBe('string');
    expect(env.state.resources.coins).toBe((2n ** 100n).toString());
    expect(typeof env.state.levelNumber).toBe('string');
    expect(typeof env.state.generator.rngCursor).toBe('string');
    expect(env.saveVersion).toBe(1);
  });

  it('resumes the current grid, tray, progress and generator after write/read', () => {
    const { storage } = makeStorage();
    const adapter = createStorageAdapter(() => storage);
    const s = baseState();
    s.generator.rngCursor = 7n;
    s.trayOrder = [5, 4, 3, 2, 1, 0];
    expect(adapter.write(serializeSave(s, RULES, SAVED_AT))).toEqual({ kind: 'ok' });
    const read = adapter.read();
    expect(read.kind).toBe('ok');
    if (read.kind === 'ok') {
      const res = parseSave(read.raw);
      expect(res.ok).toBe(true);
      if (res.ok) expect(res.state).toEqual(s);
    }
  });
});

describe('version handling', () => {
  it('refuses a future saveVersion', () => {
    const res = parseSave(mutateSave((e) => { e.saveVersion = 2; }));
    expect(res).toMatchObject({ ok: false, reason: 'unsupported-version' });
  });

  it('refuses an unknown past saveVersion', () => {
    const res = parseSave(mutateSave((e) => { e.saveVersion = 0; }));
    expect(res).toMatchObject({ ok: false, reason: 'unsupported-version' });
  });

  it('rejects a non-numeric saveVersion as schema', () => {
    const res = parseSave(mutateSave((e) => { e.saveVersion = '1'; }));
    expect(res).toMatchObject({ ok: false, reason: 'schema' });
  });

  it('refuses an unsupported level.formatVersion', () => {
    const res = parseSave(mutateSave((e) => { e.state.level.formatVersion = 2; }));
    expect(res).toMatchObject({ ok: false, reason: 'unsupported-version' });
  });

  it('does NOT reject a rulesVersion mismatch (current Rules apply)', () => {
    const res = parseSave(mutateSave((e) => { e.rulesVersion = 999; }));
    expect(res.ok).toBe(true);
  });

  it('accepts a generator algorithmVersion mismatch (M1 handles it later)', () => {
    const res = parseSave(mutateSave((e) => { e.state.generator.algorithmVersion = 42; }));
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.state.generator.algorithmVersion).toBe(42);
  });
});

describe('invalid JSON', () => {
  it.each(['', 'not json', '{', '{"saveVersion":1,', 'null', '[]', '123'])(
    'rejects %j without throwing',
    (raw) => {
      const res = parseSave(raw);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(['invalid-json', 'schema']).toContain(res.reason);
    },
  );

  it('rejects a truncated document as invalid-json', () => {
    const raw = serializeSave(baseState(), RULES, SAVED_AT);
    const res = parseSave(raw.slice(0, Math.floor(raw.length / 2)));
    expect(res).toMatchObject({ ok: false, reason: 'invalid-json' });
  });
});

describe('decimal / schema validation', () => {
  it.each([
    ['levelNumber', '01'],
    ['levelNumber', '-1'],
    ['levelNumber', '+1'],
    ['levelNumber', '1e3'],
    ['levelNumber', ' 1'],
    ['levelNumber', '1.0'],
  ])('rejects non-canonical %s=%j', (field, value) => {
    const res = parseSave(mutateSave((e) => { e.state[field] = value; }));
    expect(res).toMatchObject({ ok: false, reason: 'schema' });
  });

  it('rejects a numeric (non-string) levelNumber', () => {
    const res = parseSave(mutateSave((e) => { e.state.levelNumber = 1; }));
    expect(res).toMatchObject({ ok: false, reason: 'schema' });
  });

  it('rejects levelNumber below 1 as invariants', () => {
    const res = parseSave(mutateSave((e) => { e.state.levelNumber = '0'; }));
    expect(res).toMatchObject({ ok: false, reason: 'invariants' });
  });

  it.each(['-0', '1.5', '0x10', 'NaN', 'Infinity'])('rejects resources.coins=%j', (v) => {
    const res = parseSave(mutateSave((e) => { e.state.resources.coins = v; }));
    expect(res).toMatchObject({ ok: false, reason: 'schema' });
  });

  it('rejects a seed above uint64 max', () => {
    const res = parseSave(mutateSave((e) => { e.state.generator.seed = '18446744073709551616'; }));
    expect(res).toMatchObject({ ok: false, reason: 'schema' });
  });

  it('rejects a seed with leading zeros', () => {
    const res = parseSave(mutateSave((e) => { e.state.generator.seed = '0123'; }));
    expect(res).toMatchObject({ ok: false, reason: 'schema' });
  });

  it('accepts seed exactly at uint64 max', () => {
    const res = parseSave(mutateSave((e) => {
      e.state.generator.seed = UINT64_MAX_STR;
      e.state.level.provenance.seed = UINT64_MAX_STR;
    }));
    expect(res.ok).toBe(true);
  });

  it.each([
    ['status', 'bogus'],
    ['trayOrder', 'nope'],
    ['revealedCells', [123]],
    ['foundWords', { сад: 'bogus' }],
  ])('rejects wrong type for %s', (field, value) => {
    const res = parseSave(mutateSave((e) => { e.state[field] = value; }));
    expect(res).toMatchObject({ ok: false, reason: 'schema' });
  });

  it('rejects missing state / resources / generator', () => {
    expect(parseSave(mutateSave((e) => { delete e.state; }))).toMatchObject({ ok: false, reason: 'schema' });
    expect(parseSave(mutateSave((e) => { delete e.state.resources; }))).toMatchObject({ ok: false, reason: 'schema' });
    expect(parseSave(mutateSave((e) => { delete e.state.generator; }))).toMatchObject({ ok: false, reason: 'schema' });
  });

  it('rejects non-integer / negative coordinates', () => {
    expect(parseSave(mutateSave((e) => { e.state.level.words[0].cells[0].x = 0.5; })))
      .toMatchObject({ ok: false, reason: 'schema' });
    expect(parseSave(mutateSave((e) => { e.state.level.words[0].cells[0].y = -1; })))
      .toMatchObject({ ok: false, reason: 'schema' });
  });

  it('rejects a non-integer tray index', () => {
    const res = parseSave(mutateSave((e) => { e.state.trayOrder = [0, 1, '2', 3, 4, 5]; }));
    expect(res).toMatchObject({ ok: false, reason: 'schema' });
  });

  it('rejects malformed generator.history', () => {
    expect(parseSave(mutateSave((e) => { e.state.generator.history = 'nope'; })))
      .toMatchObject({ ok: false, reason: 'schema' });
    expect(parseSave(mutateSave((e) => { e.state.generator.history = [123]; })))
      .toMatchObject({ ok: false, reason: 'schema' });
  });

  it('rejects a bad provenance.source', () => {
    const res = parseSave(mutateSave((e) => { e.state.level.provenance.source = 'bogus'; }));
    expect(res).toMatchObject({ ok: false, reason: 'schema' });
  });
});

describe('state invariants', () => {
  it('rejects a trayOrder that is not a permutation', () => {
    const res = parseSave(mutateSave((e) => { e.state.trayOrder = [0, 1, 2, 3, 4, 4]; }));
    expect(res).toMatchObject({ ok: false, reason: 'invariants' });
  });

  it('rejects a trayOrder of wrong length', () => {
    const res = parseSave(mutateSave((e) => { e.state.trayOrder = [0, 1, 2]; }));
    expect(res).toMatchObject({ ok: false, reason: 'invariants' });
  });

  it('rejects unsorted revealedCells', () => {
    const res = parseSave(mutateSave((e) => { e.state.revealedCells = ['1,0', '0,0', '2,0']; }));
    expect(res).toMatchObject({ ok: false, reason: 'invariants' });
  });

  it('rejects duplicate revealedCells', () => {
    const res = parseSave(mutateSave((e) => { e.state.revealedCells = ['0,0', '0,0', '1,0', '2,0']; }));
    expect(res).toMatchObject({ ok: false, reason: 'invariants' });
  });

  it('rejects a revealedCell that is not a covered cell', () => {
    const res = parseSave(mutateSave((e) => { e.state.revealedCells = ['0,0', '1,0', '2,0', '9,9']; }));
    expect(res).toMatchObject({ ok: false, reason: 'invariants' });
  });

  it('rejects foundWords for a word not fully revealed', () => {
    const res = parseSave(mutateSave((e) => { e.state.foundWords = { сад: 'entered', дом: 'entered' }; }));
    expect(res).toMatchObject({ ok: false, reason: 'invariants' });
  });

  it('rejects an unknown foundWords key', () => {
    const res = parseSave(mutateSave((e) => { e.state.foundWords = { сад: 'entered', лишнее: 'entered' }; }));
    expect(res).toMatchObject({ ok: false, reason: 'invariants' });
  });

  it('rejects status=completed when not all words are found', () => {
    const res = parseSave(mutateSave((e) => { e.state.status = 'completed'; }));
    expect(res).toMatchObject({ ok: false, reason: 'invariants' });
  });

  it('rejects status=playing when all words are found', () => {
    const env = JSON.parse(serializeSave(completedState(), RULES, SAVED_AT));
    env.state.status = 'playing';
    expect(parseSave(JSON.stringify(env))).toMatchObject({ ok: false, reason: 'invariants' });
  });

  it('rejects generator.history beyond historyLimit', () => {
    const res = parseSave(mutateSave((e) => {
      e.state.generator.history = Array.from({ length: RULES.limits.historyLimit + 1 }, (_, i) => `h${i}`);
    }));
    expect(res).toMatchObject({ ok: false, reason: 'invariants' });
  });
});

describe('security limits (early guards)', () => {
  it('refuses an overlong raw document before JSON.parse (schema)', () => {
    const res = parseSave('x'.repeat(MAX_RAW_LENGTH + 1));
    expect(res).toMatchObject({ ok: false, reason: 'schema' });
    if (!res.ok) expect(res.detail).toContain(String(MAX_RAW_LENGTH));
  });

  it('refuses a well-formed but oversized document (schema)', () => {
    const raw = '{"saveVersion":1,"pad":"' + 'x'.repeat(MAX_RAW_LENGTH) + '"}';
    expect(raw.length).toBeGreaterThan(MAX_RAW_LENGTH);
    expect(parseSave(raw)).toMatchObject({ ok: false, reason: 'schema' });
  });

  it('allows exactly the size boundary through to JSON parsing', () => {
    // Within the size limit but not JSON -> invalid-json proves the guard is > not >=.
    expect(parseSave('x'.repeat(MAX_RAW_LENGTH))).toMatchObject({ ok: false, reason: 'invalid-json' });
  });

  it('rejects a non-string save defensively', () => {
    expect(parseSave(123 as unknown as string)).toMatchObject({ ok: false, reason: 'schema' });
  });

  it('quickly rejects a huge grid (invariants)', () => {
    expect(parseSave(mutateSave((e) => { e.state.level.grid.width = 1_000_000; })))
      .toMatchObject({ ok: false, reason: 'invariants' });
    expect(parseSave(mutateSave((e) => { e.state.level.grid.height = 1_000_000; })))
      .toMatchObject({ ok: false, reason: 'invariants' });
  });

  it('rejects oversized arrays early (invariants), within the raw size limit', () => {
    const cases: Array<[string, (e: Record<string, any>) => void]> = [
      ['tiles', (e) => { e.state.level.tiles = Array.from({ length: 20000 }, () => ({ index: 0, letter: 'а' })); }],
      ['words', (e) => { e.state.level.words = Array.from({ length: 5000 }, () => ({ wordId: 'аа', text: 'аа', direction: 'across', cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }] })); }],
      ['cells', (e) => { e.state.level.words[0].cells = Array.from({ length: 20000 }, () => ({ x: 0, y: 0 })); }],
      ['tray', (e) => { e.state.trayOrder = Array.from({ length: 100000 }, () => 0); }],
      ['revealed', (e) => { e.state.revealedCells = Array.from({ length: 100000 }, () => '0,0'); }],
      ['history', (e) => { e.state.generator.history = Array.from({ length: 100000 }, () => 'a'); }],
    ];
    for (const [label, fn] of cases) {
      const raw = mutateSave(fn);
      // Ensure the array guard (not the raw-size guard) is what fires.
      expect(raw.length, label).toBeLessThanOrEqual(MAX_RAW_LENGTH);
      expect(parseSave(raw), label).toMatchObject({ ok: false, reason: 'invariants' });
    }
  });

  it('rejects overlong metadata strings (schema)', () => {
    const long = 'x'.repeat(MAX_METADATA_LENGTH + 1);
    expect(parseSave(mutateSave((e) => { e.state.level.levelId = long; }))).toMatchObject({ ok: false, reason: 'schema' });
    expect(parseSave(mutateSave((e) => { e.state.level.provenance.dictionaryVersion = long; }))).toMatchObject({ ok: false, reason: 'schema' });
    expect(parseSave(mutateSave((e) => { e.state.generator.dictionaryVersion = long; }))).toMatchObject({ ok: false, reason: 'schema' });
    expect(parseSave(mutateSave((e) => { e.savedAt = long; }))).toMatchObject({ ok: false, reason: 'schema' });
    expect(parseSave(mutateSave((e) => { e.state.generator.history = [long]; }))).toMatchObject({ ok: false, reason: 'schema' });
    expect(parseSave(mutateSave((e) => { e.state.revealedCells = [long]; }))).toMatchObject({ ok: false, reason: 'schema' });
    expect(parseSave(mutateSave((e) => { e.state.foundWords = { [long]: 'entered' }; }))).toMatchObject({ ok: false, reason: 'schema' });
  });

  it('requires a single-character letter and bounded word text', () => {
    expect(parseSave(mutateSave((e) => { e.state.level.tiles[0].letter = 'аа'; })))
      .toMatchObject({ ok: false, reason: 'schema' });
    expect(parseSave(mutateSave((e) => { e.state.level.words[0].text = 'а'.repeat(RULES.limits.tilesMax + 1); })))
      .toMatchObject({ ok: false, reason: 'schema' });
  });

  it('does NOT cap resource / levelNumber bigints (no hidden gameplay limit)', () => {
    const s = baseState();
    const huge = 10n ** 5000n; // 5001 decimal digits, well beyond 4096
    s.levelNumber = huge;
    s.resources = { coins: huge, hints: huge };
    s.generator.rngCursor = huge;
    const raw = serializeSave(s, RULES, SAVED_AT);
    expect(raw.length).toBeLessThanOrEqual(MAX_RAW_LENGTH);
    const res = parseSave(raw);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.state.levelNumber).toBe(huge);
      expect(res.state.resources.coins).toBe(huge);
      expect(res.state.resources.hints).toBe(huge);
      expect(res.state.generator.rngCursor).toBe(huge);
    }
  });
});

describe('validateLevel integration', () => {
  it('rejects when validateLevel reports issues', () => {
    validateLevelMock.mockReturnValueOnce(['intersection-conflict']);
    const res = parseSave(serializeSave(baseState(), RULES, SAVED_AT));
    expect(res).toMatchObject({ ok: false, reason: 'invariants' });
    if (!res.ok) expect(res.detail).toContain('intersection-conflict');
  });

  it('stays total even if validateLevel throws', () => {
    validateLevelMock.mockImplementationOnce(() => {
      throw new Error('validator blew up');
    });
    const res = parseSave(serializeSave(baseState(), RULES, SAVED_AT));
    expect(res).toMatchObject({ ok: false, reason: 'invariants' });
  });

  it('passes the reconstructed level and RULES to validateLevel', () => {
    parseSave(serializeSave(baseState(), RULES, SAVED_AT));
    expect(validateLevelMock).toHaveBeenCalledTimes(1);
    const [levelArg, rulesArg] = validateLevelMock.mock.calls[0];
    expect(levelArg.levelId).toBe('lv1-abcd1234');
    expect(rulesArg).toBe(RULES);
  });
});

describe('real validateLevel integration', () => {
  beforeEach(() => {
    // Use the genuine generator validator for these tests.
    if (realValidateLevel) validateLevelMock.mockImplementation(realValidateLevel);
  });

  it('accepts the playing fixture as a genuinely valid level', () => {
    expect(realValidateLevel).toBeTypeOf('function');
    const res = parseSave(serializeSave(baseState(), RULES, SAVED_AT));
    expect(res.ok).toBe(true);
  });

  it('accepts the completed fixture as a genuinely valid level', () => {
    const res = parseSave(serializeSave(completedState(), RULES, SAVED_AT));
    expect(res.ok).toBe(true);
  });

  it('roundtrips through the real validator without loss', () => {
    const s = baseState();
    const res = parseSave(serializeSave(s, RULES, SAVED_AT));
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.state).toEqual(s);
  });

  it('rejects a genuinely conflicting intersection via the real validator', () => {
    // Change "дом" to "том": the shared cell (2,0) then needs both д and т.
    const raw = mutateSave((e) => {
      e.state.level.words[1].wordId = 'том';
      e.state.level.words[1].text = 'том';
    });
    const res = parseSave(raw);
    expect(res).toMatchObject({ ok: false, reason: 'invariants' });
    if (!res.ok) expect(res.detail.length).toBeGreaterThan(0);
  });
});

describe('prototype pollution safety', () => {
  it('rejects a __proto__ key in foundWords and does not pollute', () => {
    const raw = mutateSave((e) => {
      e.state.foundWords = JSON.parse('{"__proto__":{"polluted":"yes"}}');
    });
    const res = parseSave(raw);
    expect(res.ok).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect((Object.prototype as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('rejects constructor/prototype keys in foundWords', () => {
    expect(parseSave(mutateSave((e) => { e.state.foundWords = { constructor: 'entered' }; })))
      .toMatchObject({ ok: false, reason: 'schema' });
    expect(parseSave(mutateSave((e) => { e.state.foundWords = { prototype: 'entered' }; })))
      .toMatchObject({ ok: false, reason: 'schema' });
  });

  it('ignores a top-level __proto__ payload without polluting Object.prototype', () => {
    const valid = serializeSave(baseState(), RULES, SAVED_AT);
    const evil = valid.replace('{"saveVersion"', '{"__proto__":{"polluted":"yes"},"saveVersion"');
    parseSave(evil);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect((Object.prototype as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('createStorageAdapter', () => {
  it('reads empty when the key is absent', () => {
    const { storage } = makeStorage();
    expect(createStorageAdapter(() => storage).read()).toEqual({ kind: 'empty' });
  });

  it('writes then reads the same document under the single key', () => {
    const { storage, setItem, getItem } = makeStorage();
    const adapter = createStorageAdapter(() => storage);
    const raw = serializeSave(baseState(), RULES, SAVED_AT);
    expect(adapter.write(raw)).toEqual({ kind: 'ok' });
    expect(setItem).toHaveBeenCalledWith(STORAGE_KEY, raw);
    const read = adapter.read();
    expect(read).toEqual({ kind: 'ok', raw });
    expect(getItem).toHaveBeenCalledWith(STORAGE_KEY);
  });

  it('reports unavailable when getStorage throws (startup not broken)', () => {
    const adapter = createStorageAdapter(() => {
      throw new Error('no storage here');
    });
    expect(adapter.read()).toMatchObject({ kind: 'error', error: { code: 'unavailable' } });
    expect(adapter.write('x')).toMatchObject({ kind: 'error', error: { code: 'unavailable' } });
  });

  it('reports unavailable when storage is absent (default lazy get in node)', () => {
    const adapter = createStorageAdapter();
    expect(adapter.read()).toMatchObject({ kind: 'error', error: { code: 'unavailable' } });
    expect(adapter.write('x')).toMatchObject({ kind: 'error', error: { code: 'unavailable' } });
  });

  it('reports unavailable when the storage object lacks the needed method', () => {
    const adapter = createStorageAdapter(() => ({}) as unknown as Storage);
    expect(adapter.read()).toMatchObject({ kind: 'error', error: { code: 'unavailable' } });
    expect(adapter.write('x')).toMatchObject({ kind: 'error', error: { code: 'unavailable' } });
  });

  it('classifies a quota refusal on write and does NOT claim success', () => {
    const { storage } = makeStorage('old-document');
    const adapter = createStorageAdapter(() => storage);
    (storage.setItem as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw namedError('QuotaExceededError', 22, 'quota exceeded');
    });
    const res = adapter.write('new-document');
    expect(res).toMatchObject({ kind: 'error', error: { code: 'quota' } });
    // The failed write must not be reported as persisted: old value remains.
    expect(adapter.read()).toEqual({ kind: 'ok', raw: 'old-document' });
  });

  it('classifies Firefox quota (NS_ERROR_DOM_QUOTA_REACHED)', () => {
    const { storage } = makeStorage();
    const adapter = createStorageAdapter(() => storage);
    (storage.setItem as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw namedError('NS_ERROR_DOM_QUOTA_REACHED', 1014, 'quota');
    });
    expect(adapter.write('x')).toMatchObject({ kind: 'error', error: { code: 'quota' } });
  });

  it('classifies a SecurityError on read as unavailable', () => {
    const { storage } = makeStorage();
    const adapter = createStorageAdapter(() => storage);
    (storage.getItem as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw namedError('SecurityError', 18, 'access denied');
    });
    expect(adapter.read()).toMatchObject({ kind: 'error', error: { code: 'unavailable' } });
  });

  it('classifies a generic read/write failure as io', () => {
    const { storage } = makeStorage();
    const adapter = createStorageAdapter(() => storage);
    (storage.getItem as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new Error('disk read failed');
    });
    expect(adapter.read()).toMatchObject({ kind: 'error', error: { code: 'io' } });
    (storage.setItem as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new Error('disk write failed');
    });
    expect(adapter.write('x')).toMatchObject({ kind: 'error', error: { code: 'io' } });
  });

  it('never throws outward even when the storage misbehaves', () => {
    const adapter = createStorageAdapter(() => null as unknown as Storage);
    expect(() => adapter.read()).not.toThrow();
    expect(() => adapter.write('x')).not.toThrow();
  });
});

describe('migrateGenerator (M1)', () => {
  it('returns the same state when the algorithm version already matches', () => {
    const s = baseState();
    const out = migrateGenerator(s, 'dict-v2');
    expect(out).toBe(s);
    expect(out.generator.dictionaryVersion).toBe(DICT);
  });

  it('reinitialises the generator on version mismatch, preserving progress', () => {
    const s = baseState();
    s.generator.algorithmVersion = 0;
    s.generator.rngCursor = 99n;
    s.generator.history = ['a', 'b'];
    const out = migrateGenerator(s, 'dict-v2');
    expect(out.generator).toEqual({
      algorithmVersion: GENERATOR_ALGORITHM_VERSION,
      seed: s.generator.seed,
      rngCursor: 0n,
      dictionaryVersion: 'dict-v2',
      history: [],
    });
    // Level, resources, progress and levelNumber are untouched.
    expect(out.level).toEqual(s.level);
    expect(out.resources).toEqual(s.resources);
    expect(out.levelNumber).toBe(s.levelNumber);
    expect(out.status).toBe(s.status);
    expect(out.foundWords).toEqual(s.foundWords);
    expect(out.revealedCells).toEqual(s.revealedCells);
    expect(out.trayOrder).toEqual(s.trayOrder);
  });

  it('load then migrate resumes a save written by an older generator version', () => {
    const raw = mutateSave((e) => {
      e.state.generator.algorithmVersion = 0;
      e.state.generator.rngCursor = '5';
      e.state.generator.history = ['abcd1234'];
    });
    const res = parseSave(raw);
    expect(res.ok).toBe(true);
    if (res.ok) {
      const migrated = migrateGenerator(res.state, 'dict-v2');
      expect(migrated.generator.algorithmVersion).toBe(GENERATOR_ALGORITHM_VERSION);
      expect(migrated.generator.rngCursor).toBe(0n);
      expect(migrated.generator.history).toEqual([]);
      expect(migrated.level).toEqual(res.state.level);
      expect(migrated.resources).toEqual(res.state.resources);
    }
  });
});
