import type { GameState } from '../contracts';
import { GENERATOR_ALGORITHM_VERSION } from './constants';

// M1 generator migration (contracts §8). Applied by the persistence/app layer
// ONLY after a successful parseSave; parseSave itself never rejects on a
// generator version mismatch.
//
// When the stored algorithmVersion differs from the current one, the current
// level, resources, progress and levelNumber are preserved, and the generator is
// re-initialised at the current version with the SAME seed, rngCursor = 0n and
// history = []. dictionaryVersion is set to the caller-supplied current value.
//
// When the version already matches, the state is returned unchanged (its
// dictionaryVersion and generator progress are kept as-is).
export function migrateGenerator(state: GameState, dictionaryVersion: string): GameState {
  if (state.generator.algorithmVersion === GENERATOR_ALGORITHM_VERSION) {
    return state;
  }
  return {
    ...state,
    generator: {
      algorithmVersion: GENERATOR_ALGORITHM_VERSION,
      seed: state.generator.seed,
      rngCursor: 0n,
      dictionaryVersion,
      history: [],
    },
  };
}
