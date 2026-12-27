// Small client-side state helpers shared by the storefront and shop desk.
export function createStore(initial = {}) {
  let state = { ...initial }
  const listeners = new Set()
  return {
    get: () => state,
    set(patch) {
      const next = typeof patch === 'function' ? patch(state) : patch
      state = { ...state, ...next }
      for (const listener of listeners) listener(state)
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

// Storage access is always guarded. Private previews may run with storage disabled.
export function loadLocal(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback
  } catch {
    return fallback
  }
}
export function saveLocal(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}
export function loadSession(key) {
  try {
    return JSON.parse(sessionStorage.getItem(key)) ?? null
  } catch {
    return null
  }
}
export function saveSession(key, value) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}
export function clearSession(key) {
  try {
    sessionStorage.removeItem(key)
  } catch {
    // Nothing to clear when storage is unavailable.
  }
}
