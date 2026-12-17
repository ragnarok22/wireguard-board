// Applies the saved or system theme before the first paint to avoid a flash.
// Kept as an external file because the CSP forbids inline scripts.
// Keep in sync with src/lib/theme.ts.
;(function () {
  var theme = 'light'
  try {
    var saved = localStorage.getItem('wgb-theme')
    if (saved === 'light' || saved === 'dark') theme = saved
    else if (window.matchMedia('(prefers-color-scheme: dark)').matches)
      theme = 'dark'
  } catch {
    // Fall back to the light theme.
  }
  var root = document.documentElement
  if (theme === 'dark') root.classList.add('dark')
  root.style.colorScheme = theme
  var meta = document.querySelector('meta[name="theme-color"]')
  if (meta)
    meta.setAttribute('content', theme === 'dark' ? '#0b0f0e' : '#f5f7f6')
})()
