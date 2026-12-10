/**
 * Видимый список слов уровня: найденные — текстом, скрытые — длиной и статусом.
 * Он же канал для screen reader: aria-label каждого пункта человекочитаем,
 * точки-заглушки не озвучиваются. DOM пунктов стабилен в пределах уровня.
 */
import type { GameState } from '../contracts';
import { el, setAttr, setText, toggleClass } from './dom';
import { lettersLabel } from './format';

interface WordItem {
  node: HTMLElement;
  text: HTMLElement;
  status: HTMLElement;
  word: string;
}

export interface WordsView {
  root: HTMLElement;
  sync(state: GameState): void;
}

export function createWordsView(): WordsView {
  const root = el('ul', 'word-list');
  root.setAttribute('aria-label', 'Слова уровня');
  let levelId = '';
  let items: WordItem[] = [];

  function build(state: GameState): void {
    levelId = state.level.levelId;
    root.replaceChildren();
    items = state.level.words.map((word) => {
      const node = el('li', 'word-item');
      const text = el('span', 'word-text');
      const status = el('span', 'word-status');
      node.append(text, status);
      root.appendChild(node);
      return { node, text, status, word: word.text };
    });
  }

  function sync(state: GameState): void {
    if (state.level.levelId !== levelId) build(state);
    for (const item of items) {
      const foundBy = state.foundWords[item.word];
      if (foundBy) {
        const statusText = foundBy === 'entered' ? 'найдено' : 'открыто подсказкой';
        toggleClass(item.node, 'is-found', true);
        toggleClass(item.node, 'is-revealed', foundBy === 'revealed');
        setText(item.text, item.word.toUpperCase());
        setText(item.status, statusText);
        setAttr(item.node, 'aria-label', `Слово ${item.word.toUpperCase()}, ${statusText}`);
      } else {
        const length = item.word.length;
        toggleClass(item.node, 'is-found', false);
        toggleClass(item.node, 'is-revealed', false);
        setText(item.text, '•'.repeat(length));
        setText(item.status, `${length} ${lettersLabel(length)}`);
        setAttr(item.node, 'aria-label', `Скрытое слово, ${length} ${lettersLabel(length)}`);
      }
    }
  }

  return { root, sync };
}
