/**
 * Сетка уровня. DOM клеток стабилен в пределах уровня: render меняет только
 * классы/текст, поэтому фокус и указатель не ломаются. Буквы клеток выводятся
 * из level.words; скрытые клетки букву не показывают и не озвучивают.
 */
import type { GameState } from '../contracts';
import { cellKey } from '../rules';
import { el, setAttr, setText, toggleClass } from './dom';

interface CellInfo {
  letter: string;
  words: string[];
}

export interface GridView {
  root: HTMLElement;
  sync(state: GameState): void;
  destroy(): void;
}

export function createGridView(): GridView {
  const root = el('div', 'grid-scroll');
  const board = el('div', 'grid-board');
  board.setAttribute('role', 'group');
  root.appendChild(board);

  let levelId = '';
  let gridW = 0;
  let gridH = 0;
  let lastCellSize = 0;
  const cells = new Map<string, { node: HTMLElement; info: CellInfo }>();

  const observer = new ResizeObserver(() => layout());
  observer.observe(root);

  function layout(): void {
    if (gridW <= 0) return;
    const avail = root.clientWidth;
    if (avail <= 0) return;
    const gap = 3;
    let size = Math.floor((avail - (gridW - 1) * gap - 2) / gridW);
    size = Math.max(20, Math.min(46, size));
    if (size === lastCellSize) return;
    lastCellSize = size;
    board.style.setProperty('--cell', `${size}px`);
    board.style.setProperty('--gap', `${gap}px`);
    board.style.gridTemplateColumns = `repeat(${gridW}, var(--cell))`;
    board.style.gridTemplateRows = `repeat(${gridH}, var(--cell))`;
    board.style.fontSize = `${Math.max(11, Math.round(size * 0.5))}px`;
  }

  function build(state: GameState): void {
    levelId = state.level.levelId;
    gridW = state.level.grid.width;
    gridH = state.level.grid.height;
    cells.clear();
    board.replaceChildren();
    const infos = new Map<string, CellInfo>();
    for (const word of state.level.words) {
      word.cells.forEach((coord, i) => {
        const key = cellKey(coord);
        const existing = infos.get(key);
        if (existing) existing.words.push(word.wordId);
        else infos.set(key, { letter: word.text[i] ?? '', words: [word.wordId] });
      });
    }
    for (const [key, info] of infos) {
      const [xs, ys] = key.split(',');
      const node = el('div', 'cell');
      node.setAttribute('role', 'img');
      node.style.gridColumnStart = String(Number(xs) + 1);
      node.style.gridRowStart = String(Number(ys) + 1);
      board.appendChild(node);
      cells.set(key, { node, info });
    }
    setAttr(board, 'aria-label', `Сетка уровня: ${gridW} на ${gridH}`);
    lastCellSize = 0;
    layout();
  }

  function sync(state: GameState): void {
    if (state.level.levelId !== levelId) build(state);
    const revealed = new Set(state.revealedCells);
    const found = new Set(Object.keys(state.foundWords));
    for (const [key, { node, info }] of cells) {
      const isOpen = revealed.has(key);
      const inFoundWord = info.words.some((id) => found.has(id));
      toggleClass(node, 'is-open', isOpen);
      toggleClass(node, 'is-found', inFoundWord);
      setText(node, isOpen ? info.letter.toUpperCase() : '');
      setAttr(node, 'aria-label', isOpen ? `Буква ${info.letter.toUpperCase()}` : 'Скрытая буква');
    }
  }

  return {
    root,
    sync,
    destroy(): void {
      observer.disconnect();
    },
  };
}
