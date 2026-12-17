import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  applyTheme,
  readThemePreference,
  resolveTheme,
  saveThemePreference,
  systemTheme,
  themeStorageKey,
  watchSystemTheme,
} from './theme'
import { stubColorScheme } from '@/test/color-scheme'

afterEach(() => {
  document.documentElement.className = ''
  document.documentElement.style.colorScheme = ''
  document.head.innerHTML = ''
})

describe('theme preference', () => {
  it('reads only explicit light or dark choices and treats the rest as system', () => {
    expect(readThemePreference()).toBe('system')
    localStorage.setItem(themeStorageKey, 'dark')
    expect(readThemePreference()).toBe('dark')
    localStorage.setItem(themeStorageKey, 'sepia')
    expect(readThemePreference()).toBe('system')
  })

  it('stores explicit choices and forgets the key for system', () => {
    saveThemePreference('light')
    expect(localStorage.getItem(themeStorageKey)).toBe('light')
    saveThemePreference('system')
    expect(localStorage.getItem(themeStorageKey)).toBeNull()
  })

  it('falls back to system when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(readThemePreference()).toBe('system')
    expect(() => saveThemePreference('dark')).not.toThrow()
  })

  it('resolves system to the current color scheme', () => {
    expect(resolveTheme('system', 'dark')).toBe('dark')
    expect(resolveTheme('light', 'dark')).toBe('light')
    stubColorScheme(true)
    expect(systemTheme()).toBe('dark')
  })

  it('watches and unwatches color scheme changes', () => {
    const scheme = stubColorScheme(false)
    const onChange = vi.fn()
    const stop = watchSystemTheme(onChange)
    scheme.change(true)
    expect(onChange).toHaveBeenCalledOnce()
    stop()
    scheme.change(false)
    expect(onChange).toHaveBeenCalledOnce()
  })

  it('degrades to light without matchMedia', () => {
    vi.stubGlobal('matchMedia', undefined)
    expect(systemTheme()).toBe('light')
    expect(() => watchSystemTheme(vi.fn())()).not.toThrow()
  })

  it('applies the theme class, color scheme and browser chrome color', () => {
    document.head.innerHTML = '<meta name="theme-color" content="#f5f7f6" />'
    applyTheme('dark')
    expect(document.documentElement).toHaveClass('dark')
    expect(document.documentElement.style.colorScheme).toBe('dark')
    expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute(
      'content',
      '#0b0f0e',
    )
    applyTheme('light')
    expect(document.documentElement).not.toHaveClass('dark')
  })
})
