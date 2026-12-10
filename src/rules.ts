import type { Rules } from './contracts';
export const RULES: Rules = {
  rulesVersion: 1,
  fixedGrants: { coins: 50n, hints: 1n },
  rewards: { perWord: 5n, completion: 25n },
  initialResources: { coins: 0n, hints: 3n },
  limits: { gridMax: 16, tilesMax: 10, wordMinLen: 2, wordsMax: 16, starterLevels: 3, generatorMaxAttempts: 200, historyLimit: 64 },
  normalization: 'nfc-lower-yo-to-e',
};
export function normalizeWord(raw: string, minLen = RULES.limits.wordMinLen): string | null {
  const text = raw.normalize('NFC').toLowerCase().replaceAll('ё', 'е');
  return text.length >= minLen && /^[а-я]+$/.test(text) ? text : null;
}
export function cellKey(c: { x: number; y: number }): string { return `${c.x},${c.y}`; }
