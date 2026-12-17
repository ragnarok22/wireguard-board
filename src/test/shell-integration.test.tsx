import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '@/app'
import { CopyButton } from '@/components/ui/feedback'
import { windowLabel } from '@/lib/formatters'
import { saveServers } from '@/lib/server-storage'
import { themeStorageKey } from '@/lib/theme'
import { proxyTargetUrl } from './proxy-fixtures'
import {
  health,
  jsonResponse,
  live,
  server,
  serverInfo,
  systemInfo,
  vpnStats,
} from './api-fixtures'
import { stubColorScheme } from './color-scheme'

function renderApp() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  client.setQueryData(['releases'], {
    api: { status: 'none' },
    board: { status: 'none' },
  })
  return render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  )
}

function mockApi() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request, options?: RequestInit) => {
      const { pathname } = proxyTargetUrl(input, options)
      const reads: Record<string, unknown> = {
        '/readyz': health,
        '/livez': { ...live, version: '1.4.0' },
        '/v1/server': serverInfo,
        '/v1/stats': vpnStats,
        '/v1/system': systemInfo,
        '/v1/peers': { items: [], next_cursor: null },
      }
      return jsonResponse(reads[pathname] ?? { detail: 'Not found' })
    }),
  )
}

afterEach(() => {
  document.documentElement.className = ''
  document.documentElement.style.colorScheme = ''
})

describe('theme', () => {
  it('follows the system scheme until the user picks one, then remembers it', async () => {
    const scheme = stubColorScheme(false)
    const user = userEvent.setup()
    renderApp()
    expect(document.documentElement).not.toHaveClass('dark')
    act(() => scheme.change(true))
    expect(document.documentElement).toHaveClass('dark')

    await user.click(
      screen.getByRole('button', { name: 'Switch to light mode' }),
    )
    expect(document.documentElement).not.toHaveClass('dark')
    expect(localStorage.getItem(themeStorageKey)).toBe('light')
    act(() => scheme.change(true))
    expect(document.documentElement).not.toHaveClass('dark')

    await user.click(
      screen.getByRole('button', { name: 'Switch to dark mode' }),
    )
    expect(document.documentElement).toHaveClass('dark')
    expect(localStorage.getItem(themeStorageKey)).toBe('dark')
  })

  it('starts from a saved choice', () => {
    stubColorScheme(false)
    localStorage.setItem(themeStorageKey, 'dark')
    renderApp()
    expect(document.documentElement).toHaveClass('dark')
    expect(
      screen.getByRole('button', { name: 'Switch to light mode' }),
    ).toBeInTheDocument()
  })
})

describe('about', () => {
  it('shows the board version without a selected server', async () => {
    const user = userEvent.setup()
    renderApp()
    await user.click(
      screen.getByRole('button', { name: 'About WireGuard Board' }),
    )
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByLabelText(/^Board v/)).toBeInTheDocument()
    expect(dialog.getByText('No server selected')).toBeInTheDocument()
    expect(dialog.getByRole('link', { name: 'API docs' })).toHaveAttribute(
      'rel',
      'noreferrer',
    )
    await user.click(dialog.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('asks to unlock a locked server and reports an unlocked server’s API version', async () => {
    mockApi()
    saveServers([server])
    const user = userEvent.setup()
    renderApp()
    const about = screen.getByRole('button', { name: 'About WireGuard Board' })
    await user.click(about)
    expect(
      within(screen.getByRole('dialog')).getByText(
        'Unlock the server to check',
      ),
    ).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await user.type(screen.getByLabelText('API token'), 'session-secret')
    await user.click(screen.getByRole('button', { name: 'Unlock' }))
    await screen.findByRole('heading', { name: 'Server' })
    expect(screen.getByText('Connected to Amsterdam.')).toBeInTheDocument()
    expect(document.getElementById('main-content')).toHaveFocus()
    await user.click(about)
    expect(
      await within(screen.getByRole('dialog')).findByLabelText(/^API v1.4.0/),
    ).toBeInTheDocument()
  })
})

describe('dashboard details', () => {
  it('names handshake windows in natural units', () => {
    expect(windowLabel(180)).toBe('3 minutes')
    expect(windowLabel(60)).toBe('1 minute')
    expect(windowLabel(3600)).toBe('1 hour')
    expect(windowLabel(7200)).toBe('2 hours')
    expect(windowLabel(45)).toBe('45 seconds')
  })

  it('copies from an icon button and reports when copying is unavailable', async () => {
    const user = userEvent.setup()
    const writeText = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValueOnce()
      .mockRejectedValueOnce(new Error('denied'))
    const { unmount } = render(
      <CopyButton text="server-key" label="Copy public key" iconOnly />,
    )
    await user.click(screen.getByRole('button', { name: 'Copy public key' }))
    expect(writeText).toHaveBeenCalledWith('server-key')
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument()
    unmount()
    render(<CopyButton text="server-key" label="Copy public key" iconOnly />)
    await user.click(screen.getByRole('button', { name: 'Copy public key' }))
    expect(
      screen.getByRole('button', { name: 'Copy unavailable' }),
    ).toBeInTheDocument()
  })
})
