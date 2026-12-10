/**
 * Сад слов — оболочка игры (composition shell).
 *
 * API для main:
 *   mountGame(root, { getState, dispatch, rules }) → { render, setNotice, destroy }
 *
 * Оболочка только отображает GameState и отправляет Action через dispatch;
 * игровые правила, проверки слов и начисления живут в ядре. Все суммы — из
 * Rules / состояния / ActionResult. DOM-скелет стабилен: render обновляет
 * тексты и классы, не пересоздавая контейнеры (pointer/focus не ломаются).
 * Без innerHTML, без сети, без внешних ресурсов.
 */
import '../styles/garden.css';
import type { Action, ActionResult, GameState, LetterIndex, Rules } from '../contracts';
import { el, makeButton, setAttr, setText, toggleClass } from './dom';
import { coinsLabel, formatBig, hintsLabel } from './format';
import { describeResult, type NoticeTone } from './feedback';
import { createGridView } from './grid';
import { createWordsView } from './words';
import { createWheel } from './wheel';

export interface MountOptions {
  getState: () => GameState;
  dispatch: (action: Action) => ActionResult;
  rules: Rules;
}

export interface GameView {
  render: () => void;
  setNotice: (message: string) => void;
  destroy: () => void;
}

export function mountGame(root: HTMLElement, options: MountOptions): GameView {
  const { rules } = options;
  let destroyed = false;
  let lastLevelId = '';
  let lastStatus: GameState['status'] | '' = '';
  let selection: LetterIndex[] = [];
  let letterByIndex = new Map<LetterIndex, string>();

  // ----- стабильный скелет ---------------------------------------------------

  const shell = el('div', 'garden-shell');
  const decor = el('div', 'garden-decor');
  decor.setAttribute('aria-hidden', 'true');

  const header = el('header', 'garden-top');
  const titleBlock = el('div', 'title-block');
  const title = el('h1', 'game-title', 'Сад слов');
  const levelLabel = el('p', 'level-label');
  titleBlock.append(title, levelLabel);

  const resources = el('div', 'resources');
  const coinBadge = el('div', 'resource resource-coins');
  const coinIcon = el('span', 'icon icon-coin');
  coinIcon.setAttribute('aria-hidden', 'true');
  const coinValue = el('span', 'resource-value');
  const coinUnit = el('span', 'resource-unit');
  coinBadge.append(coinIcon, coinValue, coinUnit);
  const hintBadge = el('div', 'resource resource-hints');
  const hintIcon = el('span', 'icon icon-hint');
  hintIcon.setAttribute('aria-hidden', 'true');
  const hintValue = el('span', 'resource-value');
  const hintUnit = el('span', 'resource-unit');
  hintBadge.append(hintIcon, hintValue, hintUnit);
  const grantRow = el('div', 'grant-row');
  const grantCoinsBtn = makeButton(
    'btn btn-grant btn-grant-coins',
    `+${formatBig(rules.fixedGrants.coins)} ${coinsLabel(rules.fixedGrants.coins)}`,
  );
  const grantHintsBtn = makeButton(
    'btn btn-grant btn-grant-hints',
    `+${formatBig(rules.fixedGrants.hints)} ${hintsLabel(rules.fixedGrants.hints)}`,
  );
  grantRow.append(grantCoinsBtn, grantHintsBtn);
  resources.append(coinBadge, hintBadge, grantRow);
  header.append(titleBlock, resources);

  const notice = el('div', 'notice');
  notice.setAttribute('role', 'status');
  notice.setAttribute('aria-live', 'polite');
  notice.setAttribute('aria-atomic', 'true');
  notice.hidden = true;

  const progress = el('section', 'progress');
  const progressHead = el('div', 'progress-head');
  const progressText = el('span', 'progress-text');
  const progressReward = el(
    'span',
    'progress-reward',
    `за слово +${formatBig(rules.rewards.perWord)}`,
  );
  progressHead.append(progressText, progressReward);
  const progressTrack = el('div', 'progress-track');
  progressTrack.setAttribute('role', 'progressbar');
  progressTrack.setAttribute('aria-label', 'Прогресс уровня');
  progressTrack.setAttribute('aria-valuemin', '0');
  const progressFill = el('div', 'progress-fill');
  progressTrack.appendChild(progressFill);
  progress.append(progressHead, progressTrack);

  const board = el('main', 'garden-board');
  const gridPanel = el('section', 'panel grid-panel');
  gridPanel.appendChild(el('h2', 'panel-title', 'Сетка'));
  const wordsPanel = el('section', 'panel words-panel');
  wordsPanel.appendChild(el('h2', 'panel-title', 'Слова'));
  const inputPanel = el('section', 'panel input-panel');

  const preview = el('div', 'preview');
  const previewText = el('span', 'preview-text', 'Соберите слово');
  preview.appendChild(previewText);

  const controls = el('div', 'controls');
  const submitBtn = makeButton('btn btn-primary', 'Проверить слово');
  const clearBtn = makeButton('btn btn-ghost', 'Очистить');
  const shuffleBtn = makeButton('btn btn-ghost', 'Перемешать');
  const hintBtn = makeButton('btn btn-ghost btn-hint', 'Открыть букву');
  hintBtn.setAttribute('aria-label', 'Применить подсказку: открыть одну скрытую букву');
  controls.append(submitBtn, clearBtn, shuffleBtn, hintBtn);

  const inputHelp = el(
    'p',
    'input-help',
    'Клавиатура: буквы — выбор · Enter — проверить · Backspace — отменить · Esc — очистить',
  );
  inputPanel.append(preview, controls, inputHelp);

  const completion = el('section', 'completion');
  completion.hidden = true;
  const completionTitle = el('h2', 'completion-title', 'Уровень пройден!');
  const completionBonus = el(
    'p',
    'completion-bonus',
    `Бонус за завершение: +${formatBig(rules.rewards.completion)} ${coinsLabel(rules.rewards.completion)}`,
  );
  const nextBtn = makeButton('btn btn-primary btn-next', 'Следующий уровень');
  completion.append(completionTitle, completionBonus, nextBtn);

  shell.append(decor, header, notice, progress, board, completion);
  board.append(gridPanel, wordsPanel, inputPanel);
  root.appendChild(shell);

  // ----- представления -------------------------------------------------------

  const grid = createGridView();
  gridPanel.appendChild(grid.root);
  const words = createWordsView();
  wordsPanel.appendChild(words.root);

  const wheel = createWheel({
    onSelectionChange(sel) {
      selection = sel;
      updatePreview();
      updateControlStates();
    },
    onSubmit(indices) {
      submitIndices(indices);
    },
    onFeedback(text) {
      showNotice(text, 'info');
    },
  });
  inputPanel.insertBefore(wheel.root, controls);

  // ----- уведомления ---------------------------------------------------------

  function showNotice(text: string, tone: NoticeTone): void {
    if (destroyed) return;
    if (!text) {
      notice.hidden = true;
      setText(notice, '');
      return;
    }
    notice.hidden = false;
    notice.dataset.tone = tone;
    setText(notice, text);
  }

  function setNotice(message: string): void {
    showNotice(message, 'warn');
  }

  // ----- действия --------------------------------------------------------------

  function act(action: Action): ActionResult {
    const result = options.dispatch(action);
    if (destroyed) return result;
    render();
    const feedback = describeResult(result, rules, options.getState());
    if (feedback) showNotice(feedback.text, feedback.tone);
    return result;
  }

  function submitIndices(indices: LetterIndex[]): void {
    if (indices.length === 0) {
      showNotice('Сначала выберите буквы.', 'info');
      return;
    }
    act({ type: 'submitAnswer', indices });
  }

  function submitFromSelection(): void {
    const indices = wheel.getSelection();
    wheel.clearSelection();
    submitIndices(indices);
  }

  /** Перемешивание UI: crypto.getRandomValues, Fisher–Yates; ядро валидирует перестановку. */
  function shuffledOrder(current: LetterIndex[]): LetterIndex[] {
    const arr = [...current];
    if (arr.length < 2) return arr;
    for (let attempt = 0; attempt < 8; attempt++) {
      const bytes = new Uint32Array(arr.length);
      crypto.getRandomValues(bytes);
      for (let i = arr.length - 1; i > 0; i--) {
        const j = bytes[i] % (i + 1);
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      if (arr.some((v, i) => v !== current[i])) return arr;
    }
    // Детерминированный запасной вариант — поворот на одну позицию.
    return [...current.slice(1), current[0]];
  }

  grantCoinsBtn.addEventListener('click', () => act({ type: 'grantCoins' }));
  grantHintsBtn.addEventListener('click', () => act({ type: 'grantHint' }));
  submitBtn.addEventListener('click', submitFromSelection);
  clearBtn.addEventListener('click', () => wheel.clearSelection());
  shuffleBtn.addEventListener('click', () => {
    act({ type: 'shuffleTray', order: shuffledOrder(options.getState().trayOrder) });
  });
  hintBtn.addEventListener('click', () => act({ type: 'useHint' }));
  nextBtn.addEventListener('click', () => act({ type: 'advanceLevel' }));

  // ----- глобальная клавиатура ---------------------------------------------------

  function onKeyDown(e: KeyboardEvent): void {
    if (destroyed || e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target instanceof Element ? e.target : null;
    if (e.key === 'Enter') {
      const btn = target?.closest('button');
      // Enter на служебных кнопках — их нативная активация; на буквах и вне кнопок — отправка.
      if (btn && !btn.classList.contains('wheel-letter')) return;
      e.preventDefault();
      submitFromSelection();
      return;
    }
    if (e.key === 'Backspace') {
      e.preventDefault();
      wheel.undo();
      return;
    }
    if (e.key === 'Escape') {
      wheel.clearSelection();
      return;
    }
    if (e.key.length === 1 && /^[а-яё]$/i.test(e.key)) {
      if (options.getState().status !== 'playing') return;
      wheel.typeLetter(e.key);
    }
  }
  document.addEventListener('keydown', onKeyDown);

  // ----- рендер -----------------------------------------------------------------

  function updatePreview(): void {
    const letters = selection.map((i) => (letterByIndex.get(i) ?? '').toUpperCase());
    setText(previewText, letters.length > 0 ? letters.join(' ') : 'Соберите слово');
    toggleClass(preview, 'has-word', letters.length > 0);
    setAttr(
      preview,
      'aria-label',
      letters.length > 0 ? `Текущий ответ: ${letters.join('')}` : 'Ответ не выбран',
    );
  }

  function updateControlStates(): void {
    const playing = options.getState().status === 'playing';
    submitBtn.disabled = !playing || selection.length === 0;
    clearBtn.disabled = selection.length === 0;
    shuffleBtn.disabled = !playing;
    // Начисления и применение подсказки всегда доступны: решение принимает ядро
    // (hintNoStock/hintNoTarget — честный отказ без списания).
  }

  function render(): void {
    if (destroyed) return;
    const state = options.getState();
    const levelChanged = state.level.levelId !== lastLevelId;
    if (levelChanged) {
      lastLevelId = state.level.levelId;
      letterByIndex = new Map(state.level.tiles.map((t) => [t.index, t.letter]));
      selection = [];
    }
    grid.sync(state);
    words.sync(state);
    wheel.sync(state);

    setText(levelLabel, `Уровень ${formatBig(state.levelNumber)}`);
    setText(coinValue, formatBig(state.resources.coins));
    setText(coinUnit, coinsLabel(state.resources.coins));
    setAttr(coinBadge, 'aria-label', `Монеты: ${formatBig(state.resources.coins)}`);
    setText(hintValue, formatBig(state.resources.hints));
    setText(hintUnit, hintsLabel(state.resources.hints));
    setAttr(hintBadge, 'aria-label', `Подсказки: ${formatBig(state.resources.hints)}`);

    const total = state.level.words.length;
    const found = Object.keys(state.foundWords).length;
    setText(progressText, `Найдено ${found} из ${total}`);
    setAttr(progressTrack, 'aria-valuemax', String(total));
    setAttr(progressTrack, 'aria-valuenow', String(found));
    progressFill.style.width = total > 0 ? `${Math.round((found / total) * 100)}%` : '0%';

    const completed = state.status === 'completed';
    completion.hidden = !completed;
    updatePreview();
    updateControlStates();

    if (completed && lastStatus === 'playing') {
      nextBtn.focus({ preventScroll: true });
    }
    if (levelChanged && lastStatus !== '') {
      wheel.focus();
    }
    lastStatus = state.status;
  }

  function destroy(): void {
    if (destroyed) return;
    destroyed = true;
    document.removeEventListener('keydown', onKeyDown);
    wheel.destroy();
    grid.destroy();
    root.replaceChildren();
  }

  // Первый рендер при монтировании (main вызывает render после действий).
  render();

  return { render, setNotice, destroy };
}
