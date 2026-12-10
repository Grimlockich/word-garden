import { RULES } from './rules';
import { createNewGame, reduce } from './core/index';
import { DICTIONARY, STARTERS, FALLBACKS } from './content/index';
import { createStorageAdapter, parseSave, serializeSave, migrateGenerator, MAX_RAW_LENGTH } from './storage/index';
import { mountGame } from './ui/index';
import type { Action, ActionResult } from './contracts';

const root = document.getElementById('app') ?? document.body.appendChild(document.createElement('main'));
const storage = createStorageAdapter();
const read = storage.read();
const parsed = read.kind === 'ok' ? parseSave(read.raw) : null;
const bytes = new Uint32Array(2);
crypto.getRandomValues(bytes);
const seed = ((BigInt(bytes[0]) << 32n) | BigInt(bytes[1])).toString();
let state = parsed?.ok
  ? migrateGenerator(parsed.state, DICTIONARY.version)
  : createNewGame(RULES, seed, STARTERS);
let notice = read.kind === 'error'
  ? 'Хранилище недоступно. Игра работает, но прогресс может не сохраниться.'
  : parsed && !parsed.ok
    ? 'Сохранение не удалось прочитать. Начата новая игра.'
    : '';

function save(): void {
  const raw = serializeSave(state, RULES, new Date().toISOString());
  // Never claim a successful save that this version cannot subsequently load.
  const result = raw.length > MAX_RAW_LENGTH
    ? { kind: 'error' as const }
    : storage.write(raw);
  if (result.kind === 'error') {
    notice = 'Не удалось сохранить прогресс. Не закрывайте игру, если хотите продолжить текущий сеанс.';
    view.setNotice(notice);
  } else if (notice.startsWith('Не удалось сохранить прогресс.')) {
    notice = '';
    view.setNotice('');
  }
}

function dispatch(action: Action): ActionResult {
  const previous = state;
  let transition;
  try {
    transition = reduce(state, action, RULES, DICTIONARY, STARTERS, FALLBACKS);
  } catch {
    queueMicrotask(() => view.setNotice('Не удалось выполнить действие. Прогресс текущего сеанса не изменён; попробуйте ещё раз.'));
    return { kind: 'unknownAction' };
  }
  state = transition.state;
  if (state !== previous) {
    save();
    view.render();
    // UI action feedback may replace its notice after dispatch returns.
    // Keep storage failure visible instead of implying progress is persisted.
    if (notice) queueMicrotask(() => view.setNotice(notice));
  }
  return transition.result;
}

const view = mountGame(root, { getState: () => state, dispatch, rules: RULES });
view.setNotice(notice);
save();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') save();
});
window.addEventListener('pagehide', save);
