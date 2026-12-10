/**
 * ActionResult → честное сообщение игроку.
 * Все суммы берутся из результата перехода или из Rules; ядро ничего не дублирует.
 */
import type { ActionResult, GameState, Rules } from '../contracts';
import { cellKey } from '../rules';
import { coinsLabel, formatBig, hintsLabel } from './format';

export type NoticeTone = 'info' | 'good' | 'bad' | 'warn';

export interface Notice {
  text: string;
  tone: NoticeTone;
}

/** Буква клетки выводится из слов уровня (единственный источник правды, §3 контрактов). */
function cellLetter(state: GameState, cell: string): string {
  for (const word of state.level.words) {
    for (let i = 0; i < word.cells.length; i++) {
      if (cellKey(word.cells[i]) === cell) return word.text[i] ?? '';
    }
  }
  return '';
}

function quotedList(words: string[]): string {
  return words.map((w) => `«${w.toUpperCase()}»`).join(', ');
}

export function describeResult(result: ActionResult, rules: Rules, state: GameState): Notice | null {
  switch (result.kind) {
    case 'coinsGranted':
      return {
        text: `Монеты +${formatBig(result.amount)} · всего ${formatBig(result.coins)}`,
        tone: 'good',
      };
    case 'hintGranted':
      return {
        text: `Подсказки +${formatBig(result.amount)} · всего ${formatBig(result.hints)}`,
        tone: 'good',
      };
    case 'answerAccepted': {
      const parts = [
        `Слово «${result.wordId.toUpperCase()}» найдено! +${formatBig(result.wordReward)} ${coinsLabel(result.wordReward)}`,
      ];
      if (result.alsoOpenedWords.length > 0) {
        parts.push(`пересечения открыли ${quotedList(result.alsoOpenedWords)}`);
      }
      if (result.completedNow) {
        parts.push(`уровень пройден, бонус +${formatBig(result.completionBonus)}`);
      }
      return { text: parts.join(' · '), tone: 'good' };
    }
    case 'answerAlreadyFound':
      return {
        text: `«${result.wordId.toUpperCase()}» уже найдено — повторная награда не начисляется.`,
        tone: 'info',
      };
    case 'answerNotTarget':
      return { text: `Слова «${result.text.toUpperCase()}» нет в саду этого уровня.`, tone: 'bad' };
    case 'answerInvalid':
      return {
        text:
          result.reason === 'empty'
            ? 'Сначала выберите буквы.'
            : result.reason === 'duplicate-index'
              ? 'Одна и та же плитка не может использоваться дважды.'
              : 'Выбор букв вне диапазона уровня.',
        tone: 'bad',
      };
    case 'hintApplied': {
      const letter = cellLetter(state, result.cell);
      const parts = [
        `Открыта буква «${letter.toUpperCase()}» · осталось подсказок: ${formatBig(result.hintsLeft)}`,
      ];
      if (result.openedWords.length > 0) parts.push(`открыты слова: ${quotedList(result.openedWords)}`);
      if (result.completedNow) {
        parts.push(`уровень пройден, бонус +${formatBig(result.completionBonus)}`);
      }
      return { text: parts.join(' · '), tone: 'good' };
    }
    case 'hintNoStock':
      return {
        text: `Подсказок нет — списания не было. Нажмите «+${formatBig(rules.fixedGrants.hints)} ${hintsLabel(rules.fixedGrants.hints)}», чтобы пополнить запас.`,
        tone: 'info',
      };
    case 'hintNoTarget':
      return { text: 'Скрытых букв нет — подсказка не списана.', tone: 'info' };
    case 'trayShuffled':
      return { text: 'Буквы перемешаны.', tone: 'info' };
    case 'shuffleInvalid':
      return { text: 'Перемешивание не удалось — порядок букв не изменён.', tone: 'bad' };
    case 'advanced':
      return { text: `Уровень ${formatBig(result.levelNumber)} — новые слова ждут.`, tone: 'good' };
    case 'advanceNotCompleted':
      return { text: 'Сначала найдите все слова уровня.', tone: 'info' };
    case 'unknownAction':
      return null;
  }
}
