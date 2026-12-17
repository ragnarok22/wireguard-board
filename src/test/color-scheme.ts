import { vi } from 'vitest'

/** Stubs `prefers-color-scheme` with a media query whose changes tests can fire. */
export function stubColorScheme(dark: boolean) {
  const listeners = new Set<() => void>()
  const query = {
    matches: dark,
    addEventListener: vi.fn((_: string, listener: () => void) =>
      listeners.add(listener),
    ),
    removeEventListener: vi.fn((_: string, listener: () => void) =>
      listeners.delete(listener),
    ),
  }
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => query),
  )
  return {
    query,
    change(next: boolean) {
      query.matches = next
      listeners.forEach((listener) => listener())
    },
  }
}
