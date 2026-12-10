import type { Coord, LetterTile, Level, Rules, TargetWord } from '../contracts';
import { cellKey } from '../rules';
import { contentHash } from './hash';
import type { Rng } from './rng';

export interface DictWord { text: string; counts: Map<string, number>; }
export interface Profile { wordsTarget: number; baseMin: number; baseMax: number; maxTiles: number; }

const ALPHABET = 'абвгдежзийклмнопрстуфхцчшщъыьэюя';

export function letterCounts(text: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const ch of text) m.set(ch, (m.get(ch) ?? 0) + 1);
  return m;
}

type Dir = 'across' | 'down';
function perp(d: Dir): Dir { return d === 'across' ? 'down' : 'across'; }
function step(d: Dir): Coord { return d === 'across' ? { x: 1, y: 0 } : { x: 0, y: 1 }; }

interface Placed { text: string; dir: Dir; cells: Coord[]; }
interface Option { dir: Dir; cells: Coord[]; }

// Построение одного кандидата: выбор буквенного пула, составимых слов и
// инкрементальное размещение с пересечениями. Вся случайность — из rng.
// Возвращает Level | null (null = попытка неудачна, бюджет тратится дальше).
export function buildCandidate(
  rng: Rng, dictWords: readonly DictWord[], profile: Profile, rules: Rules,
  seed: string, dictVersion: string, generatorVersion: number,
): Level | null {
  const L = rules.limits;
  if (dictWords.length === 0) return null;

  let bases = dictWords.filter((w) =>
    w.text.length >= profile.baseMin && w.text.length <= profile.baseMax && w.text.length <= profile.maxTiles);
  if (bases.length === 0) {
    bases = dictWords.filter((w) =>
      w.text.length >= L.wordMinLen && w.text.length <= profile.maxTiles && w.text.length <= L.gridMax);
  }
  if (bases.length === 0) return null;
  const base = rng.pick(bases);

  // Пул букв = буквы базового слова; иногда +1 случайная буква (вариативность).
  const pool = new Map(base.counts);
  let poolSize = base.text.length;
  if (poolSize < profile.maxTiles && rng.nextFloat() < 0.5) {
    const extra = ALPHABET[rng.nextInt(ALPHABET.length)];
    pool.set(extra, (pool.get(extra) ?? 0) + 1);
    poolSize++;
  }

  const composable = dictWords.filter((w) => {
    if (w.text.length < L.wordMinLen || w.text.length > L.gridMax || w.text.length > profile.maxTiles) return false;
    for (const [ch, n] of w.counts) if ((pool.get(ch) ?? 0) < n) return false;
    return true;
  });
  const target = Math.min(profile.wordsTarget, composable.length, L.wordsMax);
  if (target < 2 || composable.length < 2) return null;

  const others = composable.filter((w) => w.text !== base.text);
  const order = [base, ...rng.shuffle(others)];

  const occupied = new Map<string, string>();
  const cellDirs = new Map<string, Set<Dir>>();
  const placed: Placed[] = [];

  function commit(text: string, dir: Dir, cells: Coord[]): void {
    for (let i = 0; i < cells.length; i++) {
      const k = cellKey(cells[i]);
      occupied.set(k, text[i]);
      let d = cellDirs.get(k);
      if (!d) { d = new Set(); cellDirs.set(k, d); }
      d.add(dir);
    }
    placed.push({ text, dir, cells });
  }

  function validPlacement(text: string, dir: Dir, cells: Coord[]): boolean {
    const st = step(dir);
    const perpOffsets: Coord[] = dir === 'across'
      ? [{ x: 0, y: -1 }, { x: 0, y: 1 }]
      : [{ x: -1, y: 0 }, { x: 1, y: 0 }];
    for (let k = 0; k < cells.length; k++) {
      const c = cells[k];
      const key = cellKey(c);
      const existing = occupied.get(key);
      if (existing !== undefined) {
        if (existing !== text[k]) return false; // конфликт букв на пересечении
        const dirs = cellDirs.get(key);
        if (dirs && dirs.has(dir)) return false; // параллельное наложение
      } else {
        // новая клетка не должна примыкать к занятым перпендикулярно слову
        for (const o of perpOffsets) {
          if (occupied.has(cellKey({ x: c.x + o.x, y: c.y + o.y }))) return false;
        }
      }
    }
    const first = cells[0], last = cells[cells.length - 1];
    if (occupied.has(cellKey({ x: first.x - st.x, y: first.y - st.y }))) return false;
    if (occupied.has(cellKey({ x: last.x + st.x, y: last.y + st.y }))) return false;
    return true;
  }

  function findOptions(text: string): Option[] {
    const options: Option[] = [];
    const seen = new Set<string>();
    for (const p of placed) {
      const dir = perp(p.dir);
      const st = step(dir);
      for (let i = 0; i < text.length; i++) {
        for (let j = 0; j < p.cells.length; j++) {
          if (text[i] !== p.text[j]) continue;
          const anchor = p.cells[j];
          const start = { x: anchor.x - st.x * i, y: anchor.y - st.y * i };
          const cells: Coord[] = [];
          for (let k = 0; k < text.length; k++) cells.push({ x: start.x + st.x * k, y: start.y + st.y * k });
          if (!validPlacement(text, dir, cells)) continue;
          const key = dir + ':' + cells.map((c) => cellKey(c)).join('|');
          if (seen.has(key)) continue;
          seen.add(key);
          options.push({ dir, cells });
        }
      }
    }
    return options;
  }

  // Первое слово — в начало координат, случайная ориентация.
  const firstDir: Dir = rng.nextFloat() < 0.5 ? 'across' : 'down';
  const st = step(firstDir);
  const firstCells: Coord[] = [];
  for (let i = 0; i < base.text.length; i++) firstCells.push({ x: st.x * i, y: st.y * i });
  commit(base.text, firstDir, firstCells);

  for (let oi = 1; oi < order.length && placed.length < target; oi++) {
    const w = order[oi];
    const options = findOptions(w.text);
    if (options.length === 0) continue; // слово не разместилось — пропускаем
    const choice = rng.pick(options);
    commit(w.text, choice.dir, choice.cells);
  }
  if (placed.length < 2) return null;

  // Нормализация координат к (0,0)
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of placed) for (const c of p.cells) {
    if (c.x < minX) minX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.x > maxX) maxX = c.x;
    if (c.y > maxY) maxY = c.y;
  }
  const width = maxX - minX + 1, height = maxY - minY + 1;
  if (width > L.gridMax || height > L.gridMax) return null;

  const words: TargetWord[] = placed.map((p) => ({
    wordId: p.text, text: p.text, direction: p.dir,
    cells: p.cells.map((c) => ({ x: c.x - minX, y: c.y - minY })),
  }));

  // Плитки = помножественное объединение букв слов (максимум по каждой букве).
  const union = new Map<string, number>();
  for (const p of placed) {
    const c = letterCounts(p.text);
    for (const [ch, n] of c) union.set(ch, Math.max(union.get(ch) ?? 0, n));
  }
  let letters: string[] = [];
  const sortedLetters = [...union.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  for (const [ch, n] of sortedLetters) for (let i = 0; i < n; i++) letters.push(ch);
  // Необязательная буква-«обманка» из пула (повтор буквы), если есть место.
  if (letters.length < L.tilesMax && rng.nextFloat() < 0.4) {
    const poolLetters = [...pool.keys()];
    if (poolLetters.length > 0) letters.push(rng.pick(poolLetters));
  }
  if (letters.length > L.tilesMax) return null;
  letters = rng.shuffle(letters);
  const tiles: LetterTile[] = letters.map((letter, i) => ({ index: i, letter }));

  const level: Level = {
    formatVersion: 1,
    levelId: '',
    grid: { width, height },
    tiles,
    words,
    provenance: { source: 'generated', generatorVersion, dictionaryVersion: dictVersion, seed },
  };
  // Непустой levelId обязателен для независимой валидации; generateNext перемаркирует под номер уровня.
  level.levelId = 'lv0-' + contentHash(level);
  return level;
}
