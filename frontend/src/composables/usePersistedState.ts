/**
 * Composable for persisting state to localStorage
 * Automatically saves and loads state from localStorage with type safety
 */

import { ref, watch, type Ref, type UnwrapRef } from 'vue';

const STORAGE_PREFIX = 'aijobsearch_';

/**
 * Creates a reactive ref that is automatically synced with localStorage
 * 
 * @param key - The localStorage key (will be prefixed with 'aijobsearch_')
 * @param defaultValue - The default value if no stored value exists
 * @returns A reactive ref that persists to localStorage
 * 
 * @example
 * ```ts
 * // Simple usage
 * const pageSize = usePersistedState('listings_pageSize', 20);
 * 
 * // Object usage
 * const filters = usePersistedState('listings_filters', { status: undefined, minScore: 0 });
 * ```
 */
export function usePersistedState<T>(key: string, defaultValue: T): Ref<UnwrapRef<T>> {
  const storageKey = STORAGE_PREFIX + key;
  
  // Try to load from localStorage
  let initialValue: T = defaultValue;
  try {
    const stored = localStorage.getItem(storageKey);
    if (stored !== null) {
      initialValue = JSON.parse(stored) as T;
    }
  } catch (e) {
    console.warn(`[usePersistedState] Failed to parse stored value for key "${storageKey}"`, e);
  }
  
  // Create the reactive ref
  const state = ref<T>(initialValue) as Ref<UnwrapRef<T>>;
  
  // Watch for changes and persist to localStorage
  watch(
    state,
    (newValue) => {
      try {
        localStorage.setItem(storageKey, JSON.stringify(newValue));
      } catch (e) {
        console.warn(`[usePersistedState] Failed to save value for key "${storageKey}"`, e);
      }
    },
    { deep: true }
  );
  
  return state;
}

/**
 * Clears a persisted state from localStorage
 * 
 * @param key - The localStorage key (will be prefixed with 'aijobsearch_')
 */
export function clearPersistedState(key: string): void {
  const storageKey = STORAGE_PREFIX + key;
  localStorage.removeItem(storageKey);
}

/**
 * Clears all persisted states from localStorage
 */
export function clearAllPersistedStates(): void {
  const keysToRemove: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(STORAGE_PREFIX)) {
      keysToRemove.push(key);
    }
  }
  keysToRemove.forEach((key) => localStorage.removeItem(key));
}
