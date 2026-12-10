import type { Coord, Rules } from '../contracts';
import { cellKey, normalizeWord } from '../rules';

// Коды нарушений. Базовые — из docs/contracts.md §8; расширенные геометрические
// (disconnected / implicit-adjacency / parallel-overlap) добавлены заданием генератора:
// связность слов, отсутствие неявных примыканий и параллельных наложений.
export type LevelIssue =
  | 'format' | 'bounds' | 'contiguity' | 'direction' | 'intersection-conflict'
  | 'letter-mismatch' | 'tiles-insufficient' | 'duplicate-word' | 'word-length'
  | 'limits' | 'provenance'
  | 'disconnected' | 'implicit-adjacency' | 'parallel-overlap';

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function isInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v);
}

// Тотальная независимая валидация: принимает unknown, никогда не бросает.
// [] = валиден. Составимость (L6) и геометрия проверяются независимо.
export function validateLevel(level: unknown, rules: Rules): string[] {
  const issues: LevelIssue[] = [];
  const add = (c: LevelIssue): void => { if (!issues.includes(c)) issues.push(c); };
  try {
    if (!isObj(level)) { add('format'); return issues; }
    const L = level;
    const limits = rules.limits;

    if (L.formatVersion !== 1) add('format');
    if (typeof L.levelId !== 'string' || L.levelId.length === 0) add('format');

    // Сетка. РАННИЙ ВЫХОД при недопустимых размерах: скан геометрии ниже — O(gw*gh),
    // огромные/небезопасные размеры не должны вызывать синхронное зависание.
    let gw = 0, gh = 0;
    const grid = L.grid;
    if (!isObj(grid) || !isInt(grid.width) || !isInt(grid.height) || grid.width < 1 || grid.height < 1) {
      add('format');
      return issues;
    }
    gw = grid.width; gh = grid.height;
    if (!Number.isSafeInteger(gw) || !Number.isSafeInteger(gh) || gw > limits.gridMax || gh > limits.gridMax) {
      add('limits');
      return issues;
    }

    // Плитки (L1): лимит массива проверяется ДО обхода/нормализации.
    const tileCounts = new Map<string, number>();
    const tiles = L.tiles;
    if (!Array.isArray(tiles) || tiles.length === 0) { add('limits'); return issues; }
    if (tiles.length > limits.tilesMax) { add('limits'); return issues; }
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      if (!isObj(t) || !isInt(t.index) || t.index !== i ||
          typeof t.letter !== 'string' || t.letter.length !== 1 ||
          normalizeWord(t.letter, 1) !== t.letter) {
        add('format');
      } else {
        tileCounts.set(t.letter, (tileCounts.get(t.letter) ?? 0) + 1);
      }
    }

    // Слова: лимит массива проверяется ДО геометрии/нормализации.
    const words = L.words;
    if (!Array.isArray(words) || words.length === 0) { add('limits'); return issues; }
    if (words.length > limits.wordsMax) { add('limits'); return issues; }

    // provenance (L7)
    const prov = L.provenance;
    if (!isObj(prov) ||
        (prov.source !== 'starter' && prov.source !== 'generated' && prov.source !== 'fallback') ||
        !isInt(prov.generatorVersion) ||
        typeof prov.dictionaryVersion !== 'string' ||
        typeof prov.seed !== 'string') {
      add('provenance');
    }

    const cellLetter = new Map<string, string>();
    const cellDirs = new Map<string, Set<string>>();
    const seenIds = new Set<string>();
    const seenTexts = new Set<string>();
    const wordCells: { dir: 'across' | 'down'; cells: Coord[]; text: string }[] = [];
    const acrossRuns = new Set<string>();
    const downRuns = new Set<string>();
    let structOk = true;

    for (const w of words) {
      if (!isObj(w)) { add('format'); structOk = false; continue; }
      const text = w.text, wordId = w.wordId, dir = w.direction, cells = w.cells;
      if (typeof text !== 'string' || typeof wordId !== 'string') { add('format'); structOk = false; continue; }
      if (wordId !== text) add('format');
      if (seenIds.has(wordId) || seenTexts.has(text)) add('duplicate-word');
      seenIds.add(wordId); seenTexts.add(text);

      // Длина слова ограничена сеткой; проверяем ДО normalize/обхода клеток (защита от огромных строк).
      if (text.length > limits.gridMax) { add('limits'); structOk = false; continue; }
      const norm = normalizeWord(text, 1);
      if (norm === null || norm !== text) { add('format'); structOk = false; continue; }
      if (text.length < limits.wordMinLen) add('word-length');
      if (dir !== 'across' && dir !== 'down') { add('direction'); structOk = false; continue; }
      if (!Array.isArray(cells) || cells.length !== text.length) { add('contiguity'); structOk = false; continue; }

      const cs: Coord[] = [];
      let cellsOk = true;
      for (const c of cells) {
        if (!isObj(c) || !isInt(c.x) || !isInt(c.y) || c.x < 0 || c.y < 0) { add('format'); cellsOk = false; break; }
        cs.push({ x: c.x, y: c.y });
      }
      if (!cellsOk) { structOk = false; continue; }

      if (gw > 0 && gh > 0) {
        for (const c of cs) if (c.x >= gw || c.y >= gh) add('bounds');
      }
      const dx = dir === 'across' ? 1 : 0, dy = dir === 'down' ? 1 : 0;
      for (let i = 1; i < cs.length; i++) {
        if (cs[i].x !== cs[i - 1].x + dx || cs[i].y !== cs[i - 1].y + dy) add('contiguity');
      }

      wordCells.push({ dir, cells: cs, text });
      for (let i = 0; i < cs.length; i++) {
        const k = cellKey(cs[i]);
        const letter = text[i];
        const prev = cellLetter.get(k);
        if (prev !== undefined && prev !== letter) add('intersection-conflict');
        else cellLetter.set(k, letter);
        let dirs = cellDirs.get(k);
        if (!dirs) { dirs = new Set(); cellDirs.set(k, dirs); }
        if (dirs.has(dir)) add('parallel-overlap');
        dirs.add(dir);
      }
      const runKey = cs.map((c) => cellKey(c)).join('|');
      if (dir === 'across') acrossRuns.add(runKey); else downRuns.add(runKey);
    }

    // L6: составимость из плиток — независимо от геометрии
    for (const wc of wordCells) {
      const need = new Map<string, number>();
      for (const ch of wc.text) need.set(ch, (need.get(ch) ?? 0) + 1);
      for (const [ch, n] of need) {
        if ((tileCounts.get(ch) ?? 0) < n) { add('tiles-insufficient'); break; }
      }
    }

    if (structOk && gw > 0 && gh > 0) {
      const occupied = new Set(cellLetter.keys());
      // Максимальность: клетка до начала и после конца слова должна быть пустой
      for (const wc of wordCells) {
        const first = wc.cells[0], last = wc.cells[wc.cells.length - 1];
        const dx = wc.dir === 'across' ? 1 : 0, dy = wc.dir === 'down' ? 1 : 0;
        if (occupied.has(cellKey({ x: first.x - dx, y: first.y - dy })) ||
            occupied.has(cellKey({ x: last.x + dx, y: last.y + dy }))) {
          add('implicit-adjacency');
        }
      }
      // Каждый максимальный горизонтальный пробег >=2 должен быть объявленным across-словом
      for (let y = 0; y < gh; y++) {
        let x = 0;
        while (x < gw) {
          if (!occupied.has(cellKey({ x, y }))) { x++; continue; }
          const run: string[] = [];
          let x2 = x;
          while (x2 < gw && occupied.has(cellKey({ x: x2, y }))) { run.push(cellKey({ x: x2, y })); x2++; }
          if (run.length >= 2 && !acrossRuns.has(run.join('|'))) add('implicit-adjacency');
          x = x2;
        }
      }
      // То же по вертикали для down
      for (let x = 0; x < gw; x++) {
        let y = 0;
        while (y < gh) {
          if (!occupied.has(cellKey({ x, y }))) { y++; continue; }
          const run: string[] = [];
          let y2 = y;
          while (y2 < gh && occupied.has(cellKey({ x, y: y2 }))) { run.push(cellKey({ x, y: y2 })); y2++; }
          if (run.length >= 2 && !downRuns.has(run.join('|'))) add('implicit-adjacency');
          y = y2;
        }
      }
      // Связность графа слов по общим клеткам
      const n = wordCells.length;
      if (n > 1) {
        const cellToWords = new Map<string, number[]>();
        wordCells.forEach((wc, i) => {
          for (const c of wc.cells) {
            const k = cellKey(c);
            const arr = cellToWords.get(k);
            if (arr) arr.push(i); else cellToWords.set(k, [i]);
          }
        });
        const adj: number[][] = Array.from({ length: n }, () => []);
        for (const arr of cellToWords.values()) {
          for (let a = 0; a < arr.length; a++) {
            for (let b = a + 1; b < arr.length; b++) {
              adj[arr[a]].push(arr[b]); adj[arr[b]].push(arr[a]);
            }
          }
        }
        const seen = new Set<number>([0]);
        const stack = [0];
        while (stack.length) {
          const u = stack.pop() as number;
          for (const v of adj[u]) if (!seen.has(v)) { seen.add(v); stack.push(v); }
        }
        if (seen.size !== n) add('disconnected');
      }
    }
    return issues;
  } catch {
    return ['format'];
  }
}
