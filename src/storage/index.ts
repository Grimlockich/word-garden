// Word Garden persistence boundary (contracts §9).
// Pure core/UI never touch localStorage directly; they go through this adapter.
export { serializeSave } from './serialize';
export { parseSave } from './parse';
export { createStorageAdapter } from './adapter';
export { migrateGenerator } from './migrate';
export {
  SAVE_FORMAT_VERSION,
  LEVEL_FORMAT_VERSION,
  GENERATOR_ALGORITHM_VERSION,
  STORAGE_KEY,
  MAX_RAW_LENGTH,
  MAX_METADATA_LENGTH,
} from './constants';
export type {
  SaveLoadResult,
  StorageAdapter,
  StorageError,
  StorageReadResult,
  StorageWriteResult,
} from '../contracts';
