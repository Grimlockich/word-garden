import { describe, it, expect, vi, afterEach } from 'vitest';
import { generateNext, validateLevel, contentHash, GENERATOR_ALGORITHM_VERSION } from '../src/generator';
import { DICTIONARY, STARTERS, FALLBACKS } from '../src/content';
import { RULES, normalizeWord } from '../src/rules';
import type { GeneratorState, Level, Rules, TargetWord, LetterTile } from '../src/contracts';

function makeGen(seed: string, cursor = 0n, history: string[] = []): GeneratorState {
  return { algorithmVersion: GENERATOR_ALGORITHM_VERSION, seed, rngCursor: cursor, dictionaryVersion: DICTIONARY.version, history };
}

function mkLevel(
  specs: { text: string; direction: 'across' | 'down'; cells: [number, number][] }[],
  tileLetters: string[],
  grid: { width: number; height: number },
  overrides: Partial<Level> = {},
): Level {
  const words: TargetWord[] = specs.map((s) => ({
    wordId: s.text, text: s.text, direction: s.direction, cells: s.cells.map(([x, y]) => ({ x, y })),
  }));
  const tiles: LetterTile[] = tileLetters.map((letter, i) => ({ index: i, letter }));
  const base: Level = {
    formatVersion: 1, levelId: '', grid, tiles, words,
    provenance: { source: 'generated', generatorVersion: 1, dictionaryVersion: DICTIONARY.version, seed: '0' },
    ...overrides,
  };
  base.levelId = 'lv0-' + contentHash(base);
  return base;
}

afterEach(() => { vi.restoreAllMocks(); });

describe('content: dictionary', () => {
  it('has honest provenance fields and a non-empty normalized word set', () => {
    expect(DICTIONARY.words.size).toBeGreaterThan(100);
    expect(typeof DICTIONARY.version).toBe('string');
    expect(DICTIONARY.version.length).toBeGreaterThan(0);
    expect(DICTIONARY.source.length).toBeGreaterThan(0);
    expect(DICTIONARY.license.length).toBeGreaterThan(0);
    for (const w of DICTIONARY.words) {
      expect(normalizeWord(w, 1)).toBe(w);
      expect(w.length).toBeGreaterThanOrEqual(2);
      expect(w.length).toBeLessThanOrEqual(8);
      expect(/^[а-я]+$/.test(w)).toBe(true);
    }
  });
});

describe('content: starters and fallbacks', () => {
  it('starters are valid, authored, and use dictionary words', () => {
    expect(STARTERS.length).toBe(RULES.limits.starterLevels);
    for (const lv of STARTERS) {
      expect(validateLevel(lv, RULES)).toEqual([]);
      expect(lv.provenance.source).toBe('starter');
      for (const w of lv.words) expect(DICTIONARY.words.has(w.text)).toBe(true);
    }
  });
  it('fallbacks are valid and authored', () => {
    expect(FALLBACKS.length).toBeGreaterThan(0);
    for (const lv of FALLBACKS) {
      expect(validateLevel(lv, RULES)).toEqual([]);
      expect(lv.provenance.source).toBe('fallback');
      for (const w of lv.words) expect(DICTIONARY.words.has(w.text)).toBe(true);
    }
  });
  it('starter 2 and fallback 3 contain repeated letters', () => {
    const dup = (lv: Level) => {
      const c = new Map<string, number>();
      for (const t of lv.tiles) c.set(t.letter, (c.get(t.letter) ?? 0) + 1);
      return [...c.values()].some((n) => n > 1);
    };
    expect(dup(STARTERS[1])).toBe(true);
    expect(dup(FALLBACKS[2])).toBe(true);
  });
});

describe('validateLevel: totality', () => {
  const junk: unknown[] = [null, undefined, 0, 1, -1, NaN, Infinity, '', 'x', true, false, [], [1, 2], {}, () => {}, Symbol('s'), 1n];
  it('never throws on arbitrary unknown input and returns an array', () => {
    for (const j of junk) {
      const r = validateLevel(j, RULES);
      expect(Array.isArray(r)).toBe(true);
    }
  });
  it('flags malformed level objects without throwing', () => {
    const cases: unknown[] = [
      { formatVersion: 2 },
      { formatVersion: 1, levelId: '', grid: null, tiles: [], words: [], provenance: null },
      { formatVersion: 1, levelId: 'x', grid: { width: 0, height: 0 }, tiles: [{ index: 0, letter: 'а' }], words: [{ wordId: 'а', text: 'а', direction: 'across', cells: [{ x: 0, y: 0 }] }], provenance: { source: 'generated', generatorVersion: 1, dictionaryVersion: 'v', seed: '0' } },
      { formatVersion: 1, levelId: 'x', grid: { width: 3, height: 3 }, tiles: [{ index: 5, letter: 'к' }], words: [{ wordId: 'кот', text: 'кот', direction: 'across', cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }] }], provenance: { source: 'generated', generatorVersion: 1, dictionaryVersion: 'v', seed: '0' } },
    ];
    for (const c of cases) {
      const r = validateLevel(c, RULES);
      expect(Array.isArray(r)).toBe(true);
      expect(r.length).toBeGreaterThan(0);
    }
  });
});

describe('validateLevel: detects specific violations', () => {
  it('bounds', () => {
    const lv = mkLevel([{ text: 'кот', direction: 'across', cells: [[0, 0], [1, 0], [2, 0]] }], ['к', 'о', 'т'], { width: 2, height: 1 });
    expect(validateLevel(lv, RULES)).toContain('bounds');
  });
  it('contiguity', () => {
    const lv = mkLevel([{ text: 'кот', direction: 'across', cells: [[0, 0], [1, 0], [3, 0]] }], ['к', 'о', 'т'], { width: 4, height: 1 });
    expect(validateLevel(lv, RULES)).toContain('contiguity');
  });
  it('direction', () => {
    const lv = mkLevel([{ text: 'кот', direction: 'diagonal' as 'across', cells: [[0, 0], [1, 0], [2, 0]] }], ['к', 'о', 'т'], { width: 3, height: 1 });
    expect(validateLevel(lv, RULES)).toContain('direction');
  });
  it('intersection-conflict', () => {
    const lv = mkLevel([
      { text: 'кот', direction: 'across', cells: [[0, 1], [1, 1], [2, 1]] },
      { text: 'так', direction: 'down', cells: [[1, 0], [1, 1], [1, 2]] },
    ], ['к', 'о', 'т', 'а'], { width: 3, height: 3 });
    expect(validateLevel(lv, RULES)).toContain('intersection-conflict');
  });
  it('tiles-insufficient (independent of geometry)', () => {
    const lv = mkLevel([{ text: 'кот', direction: 'across', cells: [[0, 0], [1, 0], [2, 0]] }], ['к', 'о'], { width: 3, height: 1 });
    const issues = validateLevel(lv, RULES);
    expect(issues).toContain('tiles-insufficient');
    expect(issues).not.toContain('implicit-adjacency');
  });
  it('duplicate-word', () => {
    const lv = mkLevel([
      { text: 'кот', direction: 'across', cells: [[0, 0], [1, 0], [2, 0]] },
      { text: 'кот', direction: 'down', cells: [[0, 0], [0, 1], [0, 2]] },
    ], ['к', 'о', 'т'], { width: 3, height: 3 });
    expect(validateLevel(lv, RULES)).toContain('duplicate-word');
  });
  it('word-length', () => {
    const lv = mkLevel([{ text: 'к', direction: 'across', cells: [[0, 0]] }], ['к'], { width: 1, height: 1 });
    expect(validateLevel(lv, RULES)).toContain('word-length');
  });
  it('limits', () => {
    const lv = mkLevel([{ text: 'кот', direction: 'across', cells: [[0, 0], [1, 0], [2, 0]] }], ['к', 'о', 'т'], { width: 20, height: 1 });
    expect(validateLevel(lv, RULES)).toContain('limits');
  });
  it('provenance', () => {
    const lv = mkLevel([{ text: 'кот', direction: 'across', cells: [[0, 0], [1, 0], [2, 0]] }], ['к', 'о', 'т'], { width: 3, height: 1 });
    const broken = { ...lv, provenance: undefined as unknown as Level['provenance'] };
    expect(validateLevel(broken, RULES)).toContain('provenance');
  });
  it('format (tile index mismatch)', () => {
    const lv = mkLevel([{ text: 'кот', direction: 'across', cells: [[0, 0], [1, 0], [2, 0]] }], ['к', 'о', 'т'], { width: 3, height: 1 });
    lv.tiles[1].index = 9;
    expect(validateLevel(lv, RULES)).toContain('format');
  });
  it('disconnected', () => {
    const lv = mkLevel([
      { text: 'кот', direction: 'across', cells: [[0, 0], [1, 0], [2, 0]] },
      { text: 'лес', direction: 'across', cells: [[0, 3], [1, 3], [2, 3]] },
    ], ['к', 'о', 'т', 'л', 'е', 'с'], { width: 3, height: 4 });
    const issues = validateLevel(lv, RULES);
    expect(issues).toContain('disconnected');
    expect(issues).not.toContain('implicit-adjacency');
  });
  it('implicit-adjacency', () => {
    const lv = mkLevel([
      { text: 'кот', direction: 'across', cells: [[0, 0], [1, 0], [2, 0]] },
      { text: 'ток', direction: 'across', cells: [[0, 1], [1, 1], [2, 1]] },
    ], ['к', 'о', 'т'], { width: 3, height: 2 });
    expect(validateLevel(lv, RULES)).toContain('implicit-adjacency');
  });
  it('parallel-overlap', () => {
    const lv = mkLevel([
      { text: 'кот', direction: 'across', cells: [[0, 0], [1, 0], [2, 0]] },
      { text: 'кот', direction: 'across', cells: [[0, 0], [1, 0], [2, 0]] },
    ], ['к', 'о', 'т'], { width: 3, height: 1 });
    expect(validateLevel(lv, RULES)).toContain('parallel-overlap');
  });
  it('valid crossing level passes cleanly', () => {
    const lv = mkLevel([
      { text: 'кот', direction: 'across', cells: [[0, 1], [1, 1], [2, 1]] },
      { text: 'ток', direction: 'down', cells: [[1, 0], [1, 1], [1, 2]] },
    ], ['к', 'о', 'т'], { width: 3, height: 3 });
    expect(validateLevel(lv, RULES)).toEqual([]);
  });
});

describe('validateLevel: malicious huge inputs terminate fast (security)', () => {
  it('huge grid dimensions return limits without scanning', () => {
    const base = mkLevel([{ text: 'кот', direction: 'across', cells: [[0, 0], [1, 0], [2, 0]] }], ['к', 'о', 'т'], { width: 3, height: 1 });
    const evil = { ...base, grid: { width: 3, height: 9001111111140991 } };
    const t0 = Date.now();
    const issues = validateLevel(evil, RULES);
    expect(Date.now() - t0).toBeLessThan(100);
    expect(issues).toContain('limits');
  });
  it('huge width and non-safe integers are rejected fast', () => {
    const base = mkLevel([{ text: 'кот', direction: 'across', cells: [[0, 0], [1, 0], [2, 0]] }], ['к', 'о', 'т'], { width: 3, height: 1 });
    for (const grid of [{ width: 1e9, height: 3 }, { width: 3, height: Number.MAX_SAFE_INTEGER + 1 }, { width: Infinity, height: 3 }, { width: NaN, height: 3 }]) {
      const t0 = Date.now();
      const issues = validateLevel({ ...base, grid }, RULES);
      expect(Date.now() - t0).toBeLessThan(100);
      expect(issues.length).toBeGreaterThan(0);
    }
  });
  it('huge tiles/words arrays are rejected before iteration', () => {
    const base = mkLevel([{ text: 'кот', direction: 'across', cells: [[0, 0], [1, 0], [2, 0]] }], ['к', 'о', 'т'], { width: 3, height: 1 });
    const manyTiles = { ...base, tiles: new Array(200000).fill({ index: 0, letter: 'к' }) };
    const manyWords = { ...base, words: new Array(200000).fill(base.words[0]) };
    let t0 = Date.now();
    expect(validateLevel(manyTiles, RULES)).toContain('limits');
    expect(Date.now() - t0).toBeLessThan(100);
    t0 = Date.now();
    expect(validateLevel(manyWords, RULES)).toContain('limits');
    expect(Date.now() - t0).toBeLessThan(100);
  });
  it('overlong word text is rejected before normalize/cell scan', () => {
    const base = mkLevel([{ text: 'кот', direction: 'across', cells: [[0, 0], [1, 0], [2, 0]] }], ['к', 'о', 'т'], { width: 3, height: 1 });
    const longText = 'к'.repeat(1000000);
    const evil = { ...base, words: [{ wordId: longText, text: longText, direction: 'across' as const, cells: [] }] };
    const t0 = Date.now();
    const issues = validateLevel(evil, RULES);
    expect(Date.now() - t0).toBeLessThan(200);
    expect(issues.length).toBeGreaterThan(0);
  });
});

describe('contentHash', () => {
  it('is 8 lowercase hex chars and stable', () => {
    const h = contentHash(STARTERS[0]);
    expect(h).toMatch(/^[0-9a-f]{8}$/);
    expect(contentHash(STARTERS[0])).toBe(h);
  });
  it('ignores provenance/levelId/formatVersion marking', () => {
    const a = STARTERS[0];
    const b: Level = { ...a, levelId: 'different', provenance: { ...a.provenance, seed: '999', source: 'fallback' } };
    expect(contentHash(b)).toBe(contentHash(a));
  });
  it('changes when content changes', () => {
    const a = STARTERS[0];
    const b: Level = { ...a, tiles: [...a.tiles].reverse() };
    expect(contentHash(b)).not.toBe(contentHash(a));
  });
  it('is independent of object key insertion order (canonical JSON)', () => {
    const a = STARTERS[0];
    const reordered = { words: a.words, tiles: a.tiles, grid: a.grid, provenance: a.provenance, levelId: a.levelId, formatVersion: a.formatVersion } as Level;
    expect(contentHash(reordered)).toBe(contentHash(a));
  });
});

describe('generateNext: determinism and budget', () => {
  it('same inputs produce identical level and generator state', () => {
    for (const seed of ['0', '1', '42', '123456789', '18446744073709551615']) {
      const gen = makeGen(seed, 7n, ['deadbeef']);
      const r1 = generateNext(gen, 4n, DICTIONARY, RULES, FALLBACKS);
      const r2 = generateNext(gen, 4n, DICTIONARY, RULES, FALLBACKS);
      expect(r1.level).toEqual(r2.level);
      expect(r1.generator).toEqual(r2.generator);
    }
  });
  it('advances rngCursor by exactly 1 and never mutates history', () => {
    const history = ['aaaaaaaa', 'bbbbbbbb'];
    const gen = makeGen('777', 5n, history);
    const { generator } = generateNext(gen, 4n, DICTIONARY, RULES, FALLBACKS);
    expect(generator.rngCursor).toBe(6n);
    expect(generator.history).toBe(history);
    expect(history).toEqual(['aaaaaaaa', 'bbbbbbbb']);
    expect(generator.algorithmVersion).toBe(GENERATOR_ALGORITHM_VERSION);
    expect(generator.dictionaryVersion).toBe(DICTIONARY.version);
  });
  it('does not call Math.random', () => {
    vi.spyOn(Math, 'random').mockImplementation(() => { throw new Error('Math.random must not be used'); });
    const r = generateNext(makeGen('31415'), 4n, DICTIONARY, RULES, FALLBACKS);
    expect(validateLevel(r.level, RULES)).toEqual([]);
  });
  it('zero budget yields a valid fallback', () => {
    const rules: Rules = { ...RULES, limits: { ...RULES.limits, generatorMaxAttempts: 0 } };
    const r = generateNext(makeGen('999'), 4n, DICTIONARY, rules, FALLBACKS);
    expect(validateLevel(r.level, RULES)).toEqual([]);
    expect(r.level.provenance.source).toBe('fallback');
  });
  it('empty or invalid fallbacks still return a valid level (emergency reserve)', () => {
    const rules: Rules = { ...RULES, limits: { ...RULES.limits, generatorMaxAttempts: 0 } };
    const r1 = generateNext(makeGen('1'), 4n, DICTIONARY, rules, []);
    expect(validateLevel(r1.level, RULES)).toEqual([]);
    const broken = [{ ...FALLBACKS[0], tiles: [] } as Level];
    const r2 = generateNext(makeGen('1'), 4n, DICTIONARY, rules, broken);
    expect(validateLevel(r2.level, RULES)).toEqual([]);
  });
  it('fallback choice is deterministic by levelNumber/seed', () => {
    const rules: Rules = { ...RULES, limits: { ...RULES.limits, generatorMaxAttempts: 0 } };
    const a = generateNext(makeGen('555'), 10n, DICTIONARY, rules, FALLBACKS);
    const b = generateNext(makeGen('555'), 10n, DICTIONARY, rules, FALLBACKS);
    expect(a.level.levelId).toBe(b.level.levelId);
  });
});

describe('generateNext: many seeds produce valid levels', () => {
  it('>=200 seeds at level 4 are all valid; most are generated (not fallback)', () => {
    let generated = 0;
    const seeds: string[] = [];
    for (let i = 0; i < 250; i++) seeds.push(String(i * 7919 + 1));
    for (const seed of seeds) {
      const { level, generator } = generateNext(makeGen(seed), 4n, DICTIONARY, RULES, FALLBACKS);
      expect(validateLevel(level, RULES)).toEqual([]);
      expect(level.levelId).toBe('lv4-' + contentHash(level));
      expect(generator.rngCursor).toBe(1n);
      if (level.provenance.source === 'generated') generated++;
      // every target word composable from tiles and present in dictionary
      for (const w of level.words) expect(DICTIONARY.words.has(w.text)).toBe(true);
    }
    expect(generated).toBeGreaterThan(150);
  });
  it('works at very large bigint level numbers without overflow', () => {
    for (const n of [2n ** 64n, 10n ** 30n, 2n ** 100n]) {
      const { level } = generateNext(makeGen('123'), n, DICTIONARY, RULES, FALLBACKS);
      expect(validateLevel(level, RULES)).toEqual([]);
      expect(level.levelId.startsWith('lv' + n.toString() + '-')).toBe(true);
    }
  });
  it('repeated-letter trays occur across seeds', () => {
    let found = false;
    for (let i = 0; i < 120 && !found; i++) {
      const { level } = generateNext(makeGen(String(i * 104729 + 5)), 12n, DICTIONARY, RULES, FALLBACKS);
      const c = new Map<string, number>();
      for (const t of level.tiles) c.set(t.letter, (c.get(t.letter) ?? 0) + 1);
      if ([...c.values()].some((n) => n > 1)) found = true;
    }
    expect(found).toBe(true);
  });
});

describe('generateNext: lazy continuation and repeat control', () => {
  function run(seed: string, count: number): { ids: string[]; hashes: string[] } {
    let gen = makeGen(seed);
    let history: string[] = [];
    const ids: string[] = [];
    const hashes: string[] = [];
    for (let n = 4n; n < 4n + BigInt(count); n++) {
      const { level, generator } = generateNext(gen, n, DICTIONARY, RULES, FALLBACKS);
      expect(validateLevel(level, RULES)).toEqual([]);
      const h = contentHash(level);
      hashes.push(h);
      ids.push(level.levelId);
      history.push(h);
      if (history.length > RULES.limits.historyLimit) history.shift();
      gen = { ...generator, history };
    }
    return { ids, hashes };
  }
  it('continues past starters with bounded history and no final level', () => {
    const { hashes } = run('2024', 80);
    expect(hashes.length).toBe(80);
    const distinct = new Set(hashes).size;
    expect(distinct).toBeGreaterThan(60); // повторы снижены историей и вариациями
  });
  it('full run is deterministic', () => {
    const a = run('777', 40);
    const b = run('777', 40);
    expect(a.ids).toEqual(b.ids);
  });
  it('250 generations complete within a reasonable time budget', () => {
    const t0 = Date.now();
    for (let i = 0; i < 250; i++) {
      generateNext(makeGen(String(i)), 4n, DICTIONARY, RULES, FALLBACKS);
    }
    const dt = Date.now() - t0;
    expect(dt).toBeLessThan(8000);
  });
});
