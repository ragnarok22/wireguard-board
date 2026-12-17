// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import type { HtmlTagDescriptor, IndexHtmlTransformHook } from 'vite'
import {
  headTags,
  isIndexable,
  resolveSiteUrl,
  robotsTxt,
  site,
  siteMetadata,
  sitemapXml,
  structuredData,
} from './site-metadata.ts'

const siteUrl = 'https://board.example.com'

function attrs(tags: HtmlTagDescriptor[], key: string) {
  return tags.find(
    (tag) => tag.attrs?.property === key || tag.attrs?.name === key,
  )?.attrs?.content
}

describe('site URL', () => {
  it('prefers SITE_URL, then the Vercel production domain, else none', () => {
    expect(
      resolveSiteUrl({
        SITE_URL: 'https://board.example.com/some/path/',
        VERCEL_PROJECT_PRODUCTION_URL: 'other.vercel.app',
      }),
    ).toBe(siteUrl)
    expect(
      resolveSiteUrl({ VERCEL_PROJECT_PRODUCTION_URL: 'board.vercel.app' }),
    ).toBe('https://board.vercel.app')
    expect(resolveSiteUrl({ SITE_URL: '  ' })).toBeUndefined()
    expect(resolveSiteUrl({})).toBeUndefined()
  })

  it('rejects values that cannot be public page URLs', () => {
    expect(() => resolveSiteUrl({ SITE_URL: 'board.example.com' })).toThrow(
      'absolute URL',
    )
    expect(() =>
      resolveSiteUrl({ SITE_URL: 'ftp://board.example.com' }),
    ).toThrow('http or https')
  })

  it('keeps boards out of search unless indexing is opted in', () => {
    expect(isIndexable({})).toBe(false)
    expect(isIndexable({ VERCEL_ENV: 'production' })).toBe(false)
    expect(isIndexable({ SITE_INDEXABLE: 'false' })).toBe(false)
    expect(isIndexable({ SITE_INDEXABLE: ' TRUE ' })).toBe(true)
    expect(isIndexable({ SITE_INDEXABLE: '1' })).toBe(true)
    expect(isIndexable({ SITE_INDEXABLE: 'true', VERCEL_ENV: 'preview' })).toBe(
      false,
    )
  })
})

describe('head tags', () => {
  it('describes the production site with absolute social URLs', () => {
    const tags = headTags({ siteUrl, indexable: true })
    expect(
      tags.find((tag) => tag.attrs?.rel === 'canonical')?.attrs?.href,
    ).toBe(`${siteUrl}/`)
    expect(attrs(tags, 'og:url')).toBe(`${siteUrl}/`)
    expect(attrs(tags, 'og:image')).toBe(`${siteUrl}/og-image.png`)
    expect(attrs(tags, 'twitter:card')).toBe('summary_large_image')
    expect(attrs(tags, 'description')).toBe(site.description)
    expect(site.description.length).toBeLessThanOrEqual(160)
    expect(site.title.length).toBeLessThanOrEqual(60)
    expect(attrs(tags, 'robots')).toBeUndefined()
  })

  it('omits URL-bound tags without a site URL and marks previews noindex', () => {
    const tags = headTags({ indexable: false })
    expect(tags.some((tag) => tag.attrs?.rel === 'canonical')).toBe(false)
    expect(attrs(tags, 'og:url')).toBeUndefined()
    expect(attrs(tags, 'og:image')).toBeUndefined()
    expect(attrs(tags, 'twitter:card')).toBe('summary')
    expect(attrs(tags, 'robots')).toBe('noindex, nofollow')

    const preview = headTags({ siteUrl, indexable: false })
    expect(preview.some((tag) => tag.attrs?.rel === 'canonical')).toBe(false)
    expect(attrs(preview, 'og:url')).toBeUndefined()
    expect(attrs(preview, 'og:image')).toBe(`${siteUrl}/og-image.png`)
  })

  it('emits structured data that cannot close its script element', () => {
    const data = JSON.parse(structuredData(siteUrl))
    expect(data).toMatchObject({
      '@type': 'WebApplication',
      url: `${siteUrl}/`,
      isAccessibleForFree: true,
      offers: { price: '0' },
    })
    expect(data).not.toHaveProperty('aggregateRating')
    expect(JSON.parse(structuredData())).not.toHaveProperty('url')
    vi.spyOn(JSON, 'stringify').mockReturnValueOnce('{"name":"</script>"}')
    expect(structuredData()).toBe('{"name":"\\u003c/script>"}')
  })
})

describe('crawl files', () => {
  it('points crawlers at the sitemap and away from the proxy', () => {
    expect(robotsTxt(siteUrl, true)).toBe(
      `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${siteUrl}/sitemap.xml\n`,
    )
    expect(robotsTxt(undefined, true)).not.toContain('Sitemap')
    // noindex pages stay crawlable so the tag and link previews are seen.
    expect(robotsTxt(siteUrl, false)).toBe(
      'User-agent: *\nAllow: /\nDisallow: /api/\n',
    )
    expect(sitemapXml(siteUrl)).toContain(`<loc>${siteUrl}/</loc>`)
  })
})

describe('vite plugin', () => {
  function run(env: Parameters<typeof siteMetadata>[0]) {
    const plugin = siteMetadata(env)
    const transform = plugin.transformIndexHtml as {
      handler: IndexHtmlTransformHook
    }
    const result = transform.handler.call(
      {} as never,
      '<head><title>WireGuard Board</title></head>',
      {
        path: '/index.html',
        filename: 'index.html',
      },
    ) as { html: string; tags: HtmlTagDescriptor[] }
    const emitted: { fileName: string; source: string }[] = []
    ;(plugin.generateBundle as (...args: unknown[]) => void).call(
      { emitFile: (file: (typeof emitted)[number]) => emitted.push(file) },
      {},
      {},
      false,
    )
    return { result, emitted }
  }

  it('sets the title, injects tags and emits robots.txt with a sitemap', () => {
    const { result, emitted } = run({
      SITE_INDEXABLE: 'true',
      VERCEL_PROJECT_PRODUCTION_URL: 'board.example.com',
    })
    expect(result.html).toContain(`<title>${site.title}</title>`)
    expect(result.tags.some((tag) => tag.attrs?.rel === 'canonical')).toBe(true)
    expect(emitted.map((file) => file.fileName)).toEqual([
      'robots.txt',
      'sitemap.xml',
    ])
  })

  it('skips the sitemap unless the build is indexable with a site URL', () => {
    expect(
      run({
        VERCEL_ENV: 'preview',
        VERCEL_PROJECT_PRODUCTION_URL: 'x.app',
      }).emitted.map((file) => file.fileName),
    ).toEqual(['robots.txt'])
    expect(run({}).emitted.map((file) => file.fileName)).toEqual(['robots.txt'])
    const fork = run({ VERCEL_PROJECT_PRODUCTION_URL: 'fork.vercel.app' })
    expect(fork.emitted.map((file) => file.fileName)).toEqual(['robots.txt'])
    expect(
      fork.result.tags.some(
        (tag) => tag.attrs?.content === 'noindex, nofollow',
      ),
    ).toBe(true)
    expect(
      run({ SITE_INDEXABLE: 'true' }).emitted.map((file) => file.fileName),
    ).toEqual(['robots.txt'])
  })
})
