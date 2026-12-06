/**
 * The browser's local storage, or null where touching it throws (storage blocked, sandboxed frame, some private
 * modes). Callers still wrap reads and writes: a quota or a policy can refuse one call even when the object exists.
 */
export function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}
