import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import { clearStaleStorageKeys } from './db';

// An in-memory stand-in for window.localStorage, so the test does not depend
// on which storage implementation the test environment happens to provide.
function createStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() { return items.size; },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => { items.delete(key); },
    setItem: (key, value) => { items.set(key, String(value)); },
  };
}

describe('clearStaleStorageKeys', () => {
  beforeEach(() => {
    vi.spyOn(console, 'debug').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test('removes every database copy cached by earlier versions of the site', () => {
    const storage = createStorage();
    vi.stubGlobal('localStorage', storage);
    const legacy = ['kenji-profile-db', 'kenji-profile-db-v2', 'kenji-profile-db-v3', 'kenji-profile-db-v4', 'kenji-profile-db-v5', 'kenji-profile-db-v6'];
    for (const key of legacy) storage.setItem(key, 'base64-database');
    storage.setItem('something-else', 'keep me');

    clearStaleStorageKeys();

    for (const key of legacy) expect(storage.getItem(key), key).toBeNull();
    expect(storage.getItem('something-else')).toBe('keep me');
  });

  test('does not throw when removing items is denied', () => {
    vi.stubGlobal('localStorage', {
      ...createStorage(),
      removeItem: () => { throw new DOMException('The operation is insecure.', 'SecurityError'); },
    });
    expect(() => clearStaleStorageKeys()).not.toThrow();
  });

  test('does not throw when localStorage itself cannot be accessed', () => {
    // Safari with all cookies blocked throws on the property access.
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() { throw new DOMException('The operation is insecure.', 'SecurityError'); },
    });
    try {
      expect(() => clearStaleStorageKeys()).not.toThrow();
    } finally {
      if (original) Object.defineProperty(globalThis, 'localStorage', original);
      else delete (globalThis as { localStorage?: unknown }).localStorage;
    }
  });
});
