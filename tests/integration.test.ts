import { describe, expect, it } from 'vitest';
import { createNewGame, reduce } from '../src/core/index';
import { DICTIONARY, STARTERS, FALLBACKS } from '../src/content/index';
import { RULES } from '../src/rules';
import { parseSave, serializeSave } from '../src/storage/index';
import { validateLevel } from '../src/generator/index';
import type { Action, GameState } from '../src/contracts';

const act = (state: GameState, action: Action) => reduce(state, action, RULES, DICTIONARY, STARTERS, FALLBACKS).state;

describe('integrated local game loop', () => {
  it('grants independently and resumes the exact partially opened grid', () => {
    let state = createNewGame(RULES, '12345', STARTERS);
    const before = state.resources;
    for (let i = 0; i < 10; i++) state = act(state, { type: 'grantCoins' });
    expect(state.resources).toEqual({ coins: before.coins + 500n, hints: before.hints });
    for (let i = 0; i < 10; i++) state = act(state, { type: 'grantHint' });
    expect(state.resources).toEqual({ coins: before.coins + 500n, hints: before.hints + 10n });
    state = act(state, { type: 'useHint' });
    expect(state.revealedCells).toHaveLength(1);
    const resumed = parseSave(serializeSave(state, RULES, '2026-12-10T00:00:00.000Z'));
    expect(resumed.ok).toBe(true);
    if (resumed.ok) expect(resumed.state).toEqual(state);
  });

  it('continues past starters for 100 levels with bounded history and roundtrip saves', () => {
    let state = createNewGame(RULES, '4294967295', STARTERS);
    for (let n = 0; n < 100; n++) {
      expect(validateLevel(state.level, RULES)).toEqual([]);
      for (const word of state.level.words) {
        const used: number[] = [];
        for (const letter of word.text) {
          const tile = state.level.tiles.find(tile => tile.letter === letter && !used.includes(tile.index));
          expect(tile).toBeDefined();
          used.push(tile!.index);
        }
        state = act(state, { type: 'submitAnswer', indices: used });
      }
      expect(state.status).toBe('completed');
      const coins = state.resources.coins;
      state = act(state, { type: 'useHint' });
      expect(state.resources.coins).toBe(coins);
      const saved = parseSave(serializeSave(state, RULES, '2026-12-10T00:00:00.000Z'));
      expect(saved.ok).toBe(true);
      if (saved.ok) state = saved.state;
      state = act(state, { type: 'advanceLevel' });
      expect(state.levelNumber).toBe(BigInt(n + 2));
      expect(state.generator.history.length).toBeLessThanOrEqual(RULES.limits.historyLimit);
    }
  }, 30000);
});
