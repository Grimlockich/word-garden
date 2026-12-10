/**
 * Форматирование чисел и русские словоформы — чистая презентация.
 * Игровых чисел здесь нет: суммы приходят из Rules / GameState / ActionResult.
 */

const THIN_SPACE = '\u2009';

/** BigInt → строка с тонкими пробелами между группами разрядов (без Number-конверсии). */
export function formatBig(value: bigint): string {
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString();
  let out = '';
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += THIN_SPACE;
    out += digits[i];
  }
  return (negative ? '−' : '') + out;
}

/** Русская плюрализация: one (1), few (2–4), many (5…); безопасно для bigint. */
export function plural(value: bigint | number, one: string, few: string, many: string): string {
  const n =
    typeof value === 'bigint'
      ? Number(((value % 100n) + 100n) % 100n)
      : Math.abs(Math.trunc(value)) % 100;
  const d = n % 10;
  if (n > 10 && n < 20) return many;
  if (d === 1) return one;
  if (d >= 2 && d <= 4) return few;
  return many;
}

export function coinsLabel(value: bigint): string {
  return plural(value, 'монета', 'монеты', 'монет');
}

export function hintsLabel(value: bigint): string {
  return plural(value, 'подсказка', 'подсказки', 'подсказок');
}

export function lettersLabel(value: number): string {
  return plural(value, 'буква', 'буквы', 'букв');
}
