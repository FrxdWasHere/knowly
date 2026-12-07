/**
 * Test-only helper: an in-memory localStorage stand-in for the node
 * vitest environment (no jsdom). Installs it on globalThis and returns
 * a cleanup that removes it again.
 */
export function installFakeLocalStorage(): () => void {
  const store = new Map<string, string>();
  const fake = {
    get length() {
      return store.size;
    },
    key(index: number): string | null {
      return [...store.keys()][index] ?? null;
    },
    getItem(key: string): string | null {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      store.set(key, String(value));
    },
    removeItem(key: string): void {
      store.delete(key);
    },
    clear(): void {
      store.clear();
    },
  };
  const previous = (globalThis as Record<string, unknown>).localStorage;
  (globalThis as Record<string, unknown>).localStorage = fake;
  return () => {
    if (previous === undefined) delete (globalThis as Record<string, unknown>).localStorage;
    else (globalThis as Record<string, unknown>).localStorage = previous;
  };
}
