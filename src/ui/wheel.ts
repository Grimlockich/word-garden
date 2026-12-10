/**
 * Круг букв: мышь, касание (Pointer Events + capture на стабильном контейнере),
 * клики и клавиатура. Контейнер и кнопки-буквы не пересоздаются при preview —
 * только при смене уровня; shuffle лишь переставляет позиции тех же кнопок.
 *
 * Выбор хранится как массив LetterIndex (индекс плитки, не позиция в круге).
 * Одинаковые буквы на разных индексах допустимы; один индекс дважды — нет.
 * Жест: ведём по буквам — добавляем; возврат на предпоследнюю — снимаем;
 * отпускание после drag отправляет ответ. Тихий клик — добавление/откат.
 * pointercancel и blur окна очищают выбор; потеря pointer capture жест не
 * отменяет (завершение подхватывается window-обработчиками).
 */
import type { GameState, LetterIndex } from '../contracts';
import { el, setAttr, svgEl, toggleClass } from './dom';

export interface WheelOptions {
  onSelectionChange(selection: LetterIndex[]): void;
  onSubmit(indices: LetterIndex[]): void;
  onFeedback(text: string): void;
}

export interface WheelView {
  root: HTMLElement;
  sync(state: GameState): void;
  getSelection(): LetterIndex[];
  clearSelection(): void;
  undo(): void;
  typeLetter(ch: string): boolean;
  focus(): void;
  destroy(): void;
}

interface Gesture {
  pointerId: number;
  startX: number;
  startY: number;
  moved: boolean;
  downIndex: LetterIndex;
  downWasSelected: boolean;
}

const DRAG_THRESHOLD = 10;

export function createWheel(options: WheelOptions): WheelView {
  const root = el('div', 'wheel');
  root.tabIndex = 0;
  root.setAttribute('role', 'group');
  root.setAttribute(
    'aria-label',
    'Круг букв: проведите по буквам, нажимайте их или вводите слово с клавиатуры',
  );

  const svg = svgEl('svg');
  svg.classList.add('wheel-line');
  svg.setAttribute('aria-hidden', 'true');
  const line = svgEl('polyline');
  line.setAttribute('fill', 'none');
  svg.appendChild(line);
  root.appendChild(svg);

  let levelId = '';
  let letterByIndex = new Map<LetterIndex, string>();
  let order: LetterIndex[] = [];
  const buttons = new Map<LetterIndex, HTMLButtonElement>();
  const centers = new Map<LetterIndex, { x: number; y: number }>();
  let selection: LetterIndex[] = [];
  let interactive = true;
  let size = 0;
  let buttonSize = 48;
  let gesture: Gesture | null = null;
  let pointerPos: { x: number; y: number } | null = null;
  let destroyed = false;

  const observer = new ResizeObserver(() => measure());
  observer.observe(root);

  // ----- геометрия ---------------------------------------------------------

  function measure(): void {
    if (destroyed) return;
    const s = root.clientWidth;
    if (s <= 0) return;
    size = s;
    const n = Math.max(1, letterByIndex.size);
    buttonSize = Math.max(44, Math.min(64, Math.floor(s * (n <= 6 ? 0.24 : 0.2))));
    svg.setAttribute('viewBox', `0 0 ${s} ${s}`);
    positionButtons();
    drawLine();
  }

  function positionButtons(): void {
    if (size <= 0 || order.length === 0) return;
    const radius = size / 2 - buttonSize / 2 - 4;
    const n = order.length;
    order.forEach((index, i) => {
      const angle = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      const x = size / 2 + radius * Math.cos(angle);
      const y = size / 2 + radius * Math.sin(angle);
      centers.set(index, { x, y });
      const btn = buttons.get(index);
      if (!btn) return;
      btn.style.width = `${buttonSize}px`;
      btn.style.height = `${buttonSize}px`;
      btn.style.left = `${x - buttonSize / 2}px`;
      btn.style.top = `${y - buttonSize / 2}px`;
      btn.style.fontSize = `${Math.round(buttonSize * 0.42)}px`;
    });
  }

  function localPoint(e: PointerEvent): { x: number; y: number } {
    const rect = root.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  /** Hit test по геометрии: ближайший центр плитки в пределах радиуса + допуск. */
  function hitTest(p: { x: number; y: number }): LetterIndex | null {
    let best: LetterIndex | null = null;
    let bestDist = Infinity;
    const tolerance = buttonSize / 2 + 6;
    for (const [index, c] of centers) {
      const d = Math.hypot(p.x - c.x, p.y - c.y);
      if (d <= tolerance && d < bestDist) {
        best = index;
        bestDist = d;
      }
    }
    return best;
  }

  // ----- выбор -------------------------------------------------------------

  function drawLine(): void {
    const pts: string[] = [];
    for (const index of selection) {
      const c = centers.get(index);
      if (c) pts.push(`${c.x},${c.y}`);
    }
    if (gesture && pointerPos && selection.length > 0) {
      pts.push(`${pointerPos.x},${pointerPos.y}`);
    }
    line.setAttribute('points', pts.join(' '));
    toggleClass(svg, 'is-active', pts.length > 0);
  }

  function emitChange(): void {
    for (const [index, btn] of buttons) {
      const selected = selection.includes(index);
      toggleClass(btn, 'is-selected', selected);
      setAttr(btn, 'aria-pressed', selected ? 'true' : 'false');
    }
    drawLine();
    options.onSelectionChange([...selection]);
  }

  function push(index: LetterIndex): void {
    if (!interactive || selection.includes(index)) return;
    selection.push(index);
    emitChange();
  }

  function pop(): void {
    if (selection.length === 0) return;
    selection.pop();
    emitChange();
  }

  function clearSelection(): void {
    if (selection.length === 0) {
      drawLine();
      return;
    }
    selection = [];
    emitChange();
  }

  /** Клик/тап по плитке: новая — добавить; последняя — снять; ранняя — откатить до неё. */
  function applyTap(index: LetterIndex): void {
    if (!interactive) return;
    const pos = selection.indexOf(index);
    if (pos === -1) push(index);
    else if (pos === selection.length - 1) pop();
    else {
      selection = selection.slice(0, pos + 1);
      emitChange();
    }
  }

  // ----- pointer-жест ------------------------------------------------------

  function onPointerDown(e: PointerEvent): void {
    if (destroyed || !interactive || gesture) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const p = localPoint(e);
    const index = hitTest(p);
    if (index === null) return;
    e.preventDefault();
    root.focus({ preventScroll: true });
    const wasSelected = selection.includes(index);
    gesture = {
      pointerId: e.pointerId,
      startX: p.x,
      startY: p.y,
      moved: false,
      downIndex: index,
      downWasSelected: wasSelected,
    };
    pointerPos = p;
    if (!wasSelected) push(index);
    else drawLine();
    try {
      root.setPointerCapture(e.pointerId);
    } catch {
      // capture может быть недоступен — жест продолжится по bubbled-событиям
    }
  }

  function onPointerMove(e: PointerEvent): void {
    if (!gesture || e.pointerId !== gesture.pointerId) return;
    const p = localPoint(e);
    pointerPos = p;
    if (
      !gesture.moved &&
      Math.hypot(p.x - gesture.startX, p.y - gesture.startY) > DRAG_THRESHOLD
    ) {
      gesture.moved = true;
    }
    if (gesture.moved) {
      const index = hitTest(p);
      if (index !== null) {
        if (!selection.includes(index)) push(index);
        else if (selection.length >= 2 && selection[selection.length - 2] === index) pop();
      }
    }
    drawLine();
  }

  function onPointerUp(e: PointerEvent): void {
    if (!gesture || e.pointerId !== gesture.pointerId) return;
    const g = gesture;
    gesture = null;
    pointerPos = null;
    try {
      root.releasePointerCapture(e.pointerId);
    } catch {
      // уже отпущен
    }
    if (!interactive) {
      clearSelection();
      return;
    }
    if (g.moved && selection.length >= 2) {
      const indices = [...selection];
      clearSelection();
      options.onSubmit(indices);
      return;
    }
    if (!g.moved && g.downWasSelected) applyTap(g.downIndex);
    else drawLine();
  }

  function onPointerCancel(e: PointerEvent): void {
    if (!gesture || e.pointerId !== gesture.pointerId) return;
    gesture = null;
    pointerPos = null;
    clearSelection();
  }

  // Потеря capture (в т.ч. спонтанная в некоторых headless-движках) НЕ отменяет
  // жест: события внутри круга продолжают всплывать к контейнеру, а завершение
  // вне круга подхватят window-обработчики ниже. Выбор при lostpointercapture
  // не очищаем — отмена жеста приходит только через pointercancel/blur.

  /** Fallback: pointerup/cancel вне контейнера при потерянном capture. */
  function onWindowPointerUp(e: PointerEvent): void {
    if (gesture && e.pointerId === gesture.pointerId) onPointerUp(e);
  }

  function onWindowPointerCancel(e: PointerEvent): void {
    if (gesture && e.pointerId === gesture.pointerId) onPointerCancel(e);
  }

  function onBlur(): void {
    if (destroyed) return;
    gesture = null;
    pointerPos = null;
    clearSelection();
  }

  function onVisibility(): void {
    if (document.visibilityState === 'hidden') onBlur();
  }

  // ----- клавиатура и клики --------------------------------------------------

  function onButtonClick(e: MouseEvent): void {
    if (destroyed || !interactive) return;
    // Pointer-ввод полностью обработан контейнером; здесь только клавиатура/SR
    // (нативный click от Enter/Space имеет detail === 0).
    if (e.detail !== 0) return;
    const btn = e.currentTarget as HTMLButtonElement;
    applyTap(Number(btn.dataset.index));
  }

  function onRootKeyDown(e: KeyboardEvent): void {
    if (destroyed || !interactive) return;
    const keys = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'];
    if (!keys.includes(e.key)) return;
    const btns = order
      .map((i) => buttons.get(i))
      .filter((b): b is HTMLButtonElement => b !== undefined);
    if (btns.length === 0) return;
    const forward = e.key === 'ArrowRight' || e.key === 'ArrowDown';
    let pos = btns.indexOf(document.activeElement as HTMLButtonElement);
    pos = pos === -1 ? 0 : (pos + (forward ? 1 : -1) + btns.length) % btns.length;
    e.preventDefault();
    btns[pos].focus({ preventScroll: true });
  }

  /**
   * Русский ввод с клавиатуры: свободный индекс с нужной буквой в порядке круга.
   * ё трактуем как е — политика нормализации уровня (nfc-lower-yo-to-e);
   * проверку слова выполняет ядро, не UI.
   */
  function typeLetter(ch: string): boolean {
    if (!interactive) return false;
    const lower = ch.toLowerCase();
    const target = lower === 'ё' ? 'е' : lower;
    const candidates = order.filter((i) => letterByIndex.get(i) === target);
    if (candidates.length === 0) return false;
    const free = candidates.find((i) => !selection.includes(i));
    if (free === undefined) {
      options.onFeedback(`Все буквы «${target.toUpperCase()}» уже задействованы.`);
      return false;
    }
    push(free);
    return true;
  }

  // ----- сборка и синхронизация ---------------------------------------------

  function build(state: GameState): void {
    levelId = state.level.levelId;
    letterByIndex = new Map(state.level.tiles.map((t) => [t.index, t.letter]));
    order = [...state.trayOrder];
    selection = [];
    gesture = null;
    pointerPos = null;
    for (const btn of buttons.values()) btn.remove();
    buttons.clear();
    centers.clear();
    for (const tile of state.level.tiles) {
      const btn = el('button', 'wheel-letter', tile.letter.toUpperCase());
      btn.type = 'button';
      btn.dataset.index = String(tile.index);
      btn.setAttribute('aria-pressed', 'false');
      btn.setAttribute('aria-label', `Буква ${tile.letter.toUpperCase()}`);
      btn.addEventListener('click', onButtonClick);
      root.appendChild(btn);
      buttons.set(tile.index, btn);
    }
    measure();
    emitChange();
  }

  function sync(state: GameState): void {
    if (state.level.levelId !== levelId) {
      build(state);
    } else {
      const nextOrder = state.trayOrder;
      if (nextOrder.join(',') !== order.join(',')) {
        order = [...nextOrder];
        positionButtons();
        drawLine();
      }
    }
    const nowInteractive = state.status === 'playing';
    if (interactive !== nowInteractive) {
      interactive = nowInteractive;
      if (!interactive) {
        gesture = null;
        pointerPos = null;
        clearSelection();
      }
    }
    for (const btn of buttons.values()) btn.disabled = !interactive;
    setAttr(root, 'aria-disabled', interactive ? 'false' : 'true');
  }

  root.addEventListener('pointerdown', onPointerDown);
  root.addEventListener('pointermove', onPointerMove);
  root.addEventListener('pointerup', onPointerUp);
  root.addEventListener('pointercancel', onPointerCancel);
  root.addEventListener('keydown', onRootKeyDown);
  window.addEventListener('pointerup', onWindowPointerUp);
  window.addEventListener('pointercancel', onWindowPointerCancel);
  window.addEventListener('blur', onBlur);
  document.addEventListener('visibilitychange', onVisibility);

  return {
    root,
    sync,
    getSelection(): LetterIndex[] {
      return [...selection];
    },
    clearSelection,
    undo(): void {
      pop();
    },
    typeLetter,
    focus(): void {
      root.focus({ preventScroll: true });
    },
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      observer.disconnect();
      root.removeEventListener('pointerdown', onPointerDown);
      root.removeEventListener('pointermove', onPointerMove);
      root.removeEventListener('pointerup', onPointerUp);
      root.removeEventListener('pointercancel', onPointerCancel);
      root.removeEventListener('keydown', onRootKeyDown);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerCancel);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
