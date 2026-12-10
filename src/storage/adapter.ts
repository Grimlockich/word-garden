import type {
  StorageAdapter,
  StorageError,
  StorageReadResult,
  StorageWriteResult,
} from '../contracts';
import { STORAGE_KEY } from './constants';

// Local-storage adapter behind the StorageAdapter interface (contracts §9).
// - Synchronous read/write; the app writes after each successful transition.
// - Total: no method throws outward. An unavailable storage is a diagnosable
//   error result, never a crash, so startup is not broken.
// - write reports 'ok' only after setItem actually succeeded; a quota/io refusal
//   is returned honestly so the caller can warn that progress is NOT saved.

type UnknownRecord = { name?: unknown; code?: unknown; message?: unknown };

function classify(e: unknown): StorageError {
  const err = (typeof e === 'object' && e !== null ? e : {}) as UnknownRecord;
  const name = typeof err.name === 'string' ? err.name : '';
  const code = typeof err.code === 'number' ? err.code : undefined;
  const message = typeof err.message === 'string' ? err.message : String(e);

  // DOMException QuotaExceededError (22) / Firefox NS_ERROR_DOM_QUOTA_REACHED (1014).
  if (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    code === 22 ||
    code === 1014 ||
    /quota/i.test(message)
  ) {
    return { code: 'quota', message };
  }
  // SecurityError (18): storage access blocked (private mode / permissions).
  if (name === 'SecurityError' || code === 18 || /security|denied|access/i.test(message)) {
    return { code: 'unavailable', message };
  }
  return { code: 'io', message };
}

function unavailable(message: string): StorageError {
  return { code: 'unavailable', message };
}

export function createStorageAdapter(getStorage?: () => Storage): StorageAdapter {
  // Lazy resolve: nothing touches localStorage at construction time. The default
  // getter reads globalThis.localStorage only when an operation runs, and a
  // throwing/absent storage resolves to null instead of breaking startup.
  const resolve = (): Storage | null => {
    try {
      const s = getStorage
        ? getStorage()
        : (globalThis as { localStorage?: Storage }).localStorage;
      return s ?? null;
    } catch {
      return null;
    }
  };

  return {
    read(): StorageReadResult {
      const s = resolve();
      if (!s || typeof s.getItem !== 'function') {
        return { kind: 'error', error: unavailable('localStorage is unavailable') };
      }
      try {
        const raw = s.getItem(STORAGE_KEY);
        if (raw === null || raw === undefined) return { kind: 'empty' };
        if (typeof raw !== 'string') {
          return { kind: 'error', error: { code: 'io', message: 'getItem returned a non-string' } };
        }
        return { kind: 'ok', raw };
      } catch (e) {
        return { kind: 'error', error: classify(e) };
      }
    },

    write(raw: string): StorageWriteResult {
      const s = resolve();
      if (!s || typeof s.setItem !== 'function') {
        return { kind: 'error', error: unavailable('localStorage is unavailable') };
      }
      try {
        s.setItem(STORAGE_KEY, raw);
        return { kind: 'ok' };
      } catch (e) {
        // Honest refusal: success is never claimed when setItem threw.
        return { kind: 'error', error: classify(e) };
      }
    },
  };
}
