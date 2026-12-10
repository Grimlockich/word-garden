export type LetterIndex = number;
export type CellKey = string;
export type WordId = string;
export type FoundBy = 'entered' | 'revealed';
export interface Coord { x: number; y: number }
export interface LetterTile { index: number; letter: string }
export interface TargetWord {
  wordId: string; text: string; direction: 'across' | 'down'; cells: Coord[];
}
export interface Level {
  formatVersion: 1;
  levelId: string;
  grid: { width: number; height: number };
  tiles: LetterTile[];
  words: TargetWord[];
  provenance: { source: 'starter' | 'generated' | 'fallback'; generatorVersion: number; dictionaryVersion: string; seed: string };
}
export interface Rules {
  rulesVersion: 1;
  fixedGrants: { coins: 50n; hints: 1n };
  rewards: { perWord: bigint; completion: bigint };
  initialResources: { coins: bigint; hints: bigint };
  limits: { gridMax: number; tilesMax: number; wordMinLen: number; wordsMax: number; starterLevels: number; generatorMaxAttempts: number; historyLimit: number };
  normalization: 'nfc-lower-yo-to-e';
}
export interface GeneratorState {
  algorithmVersion: number; seed: string; rngCursor: bigint; dictionaryVersion: string; history: string[];
}
export interface Dictionary { version: string; source: string; license: string; words: ReadonlySet<string> }
export interface GameState {
  levelNumber: bigint; status: 'playing' | 'completed'; level: Level;
  trayOrder: number[]; foundWords: Record<string, FoundBy>; revealedCells: string[];
  resources: { coins: bigint; hints: bigint }; generator: GeneratorState;
}
export type Action =
  | { type: 'grantCoins' } | { type: 'grantHint' } | { type: 'useHint' }
  | { type: 'submitAnswer'; indices: number[] }
  | { type: 'shuffleTray'; order: number[] } | { type: 'advanceLevel' };
export type ActionResult =
  | { kind: 'coinsGranted'; amount: 50n; coins: bigint; hints: bigint }
  | { kind: 'hintGranted'; amount: 1n; coins: bigint; hints: bigint }
  | { kind: 'answerAccepted'; wordId: string; revealed: string[]; alsoOpenedWords: string[]; wordReward: bigint; completedNow: boolean; completionBonus: bigint; coins: bigint }
  | { kind: 'answerAlreadyFound'; wordId: string }
  | { kind: 'answerNotTarget'; text: string }
  | { kind: 'answerInvalid'; reason: 'empty' | 'duplicate-index' | 'index-out-of-range' }
  | { kind: 'hintApplied'; cell: string; hintsLeft: bigint; openedWords: string[]; completedNow: boolean; completionBonus: bigint; coins: bigint }
  | { kind: 'hintNoStock' } | { kind: 'hintNoTarget' }
  | { kind: 'trayShuffled'; order: number[] } | { kind: 'shuffleInvalid' }
  | { kind: 'advanced'; levelNumber: bigint; levelId: string; source: Level['provenance']['source'] }
  | { kind: 'advanceNotCompleted' } | { kind: 'unknownAction' };
export type SaveLoadResult = { ok: true; state: GameState } | { ok: false; reason: 'invalid-json' | 'unsupported-version' | 'schema' | 'invariants'; detail: string };
export type StorageError = { code: 'unavailable' | 'quota' | 'io'; message: string };
export type StorageReadResult = { kind: 'ok'; raw: string } | { kind: 'empty' } | { kind: 'error'; error: StorageError };
export type StorageWriteResult = { kind: 'ok' } | { kind: 'error'; error: StorageError };
export interface StorageAdapter { read(): StorageReadResult; write(raw: string): StorageWriteResult }
