import type { HtmlTagDescriptor, Plugin } from 'vite'

/** Build-time environment; only the keys below are read. */
export type SiteEnv = Partial<
  Record<
    | 'SITE_URL'
    | 'SITE_INDEXABLE'
    | 'VERCEL_PROJECT_PRODUCTION_URL'
    | 'VERCEL_ENV',
    string | undefined
  >
>

export const site = {
  name: 'WireGuard Board',
  title: 'WireGuard Board · Web dashboard for WireGuard servers',
  description:
    'Self-hosted web dashboard for WireGuard servers. Add peers, download configs and QR codes, and watch traffic and health through wireguard-api.',
  image: {
    path: '/og-image.png',
    width: 1200,
    height: 630,
    alt: 'WireGuard Board: one board for all your WireGuard servers.',
  },
  license: 'https://www.gnu.org/licenses/gpl-3.0.html',
}

/**
 * The public origin used for canonical, Open Graph and sitemap URLs.
 * `SITE_URL` wins; Vercel builds fall back to the project's production domain,
 * so forks deployed to their own project describe their own site. Without
 * either, absolute-URL tags are left out instead of pointing somewhere wrong.
 */
export function resolveSiteUrl(env: SiteEnv): string | undefined {
  const explicit = env.SITE_URL?.trim()
  const vercel = env.VERCEL_PROJECT_PRODUCTION_URL?.trim()
  const candidate = explicit || (vercel ? `https://${vercel}` : '')
  if (!candidate) return undefined
  let url: URL
  try {
    url = new URL(candidate)
  } catch {
    throw new Error(`SITE_URL must be an absolute URL, got "${candidate}".`)
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:')
    throw new Error(`SITE_URL must use http or https, got "${candidate}".`)
  return url.origin
}

/**
 * A board is an admin panel, so builds are noindex unless SITE_INDEXABLE opts
 * in. Vercel previews never compete with production in search.
 */
export function isIndexable(env: SiteEnv) {
  if (env.VERCEL_ENV === 'preview') return false
  return ['1', 'true'].includes(env.SITE_INDEXABLE?.trim().toLowerCase() ?? '')
}

function meta(attribute: 'name' | 'property', key: string, content: string) {
  return {
    tag: 'meta',
    attrs: { [attribute]: key, content },
    injectTo: 'head',
  } satisfies HtmlTagDescriptor
}

export function structuredData(siteUrl?: string) {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: site.name,
    description: site.description,
    ...(siteUrl && { url: `${siteUrl}/`, image: siteUrl + site.image.path }),
    applicationCategory: 'DeveloperApplication',
    operatingSystem: 'Any',
    browserRequirements: 'Requires JavaScript.',
    isAccessibleForFree: true,
    license: site.license,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  }
  // Keep "</script>" sequences from closing the data block.
  return JSON.stringify(data).replace(/</g, '\\u003c')
}

export function headTags({
  siteUrl,
  indexable,
}: {
  siteUrl?: string
  indexable: boolean
}): HtmlTagDescriptor[] {
  const image = siteUrl && siteUrl + site.image.path
  // A noindex page should not also declare itself the canonical public page.
  const pageUrl = indexable && siteUrl ? `${siteUrl}/` : undefined
  return [
    meta('name', 'description', site.description),
    ...(indexable ? [] : [meta('name', 'robots', 'noindex, nofollow')]),
    ...(pageUrl
      ? [
          {
            tag: 'link',
            attrs: { rel: 'canonical', href: pageUrl },
            injectTo: 'head',
          } satisfies HtmlTagDescriptor,
        ]
      : []),
    meta('property', 'og:type', 'website'),
    meta('property', 'og:site_name', site.name),
    meta('property', 'og:title', site.title),
    meta('property', 'og:description', site.description),
    meta('property', 'og:locale', 'en_US'),
    ...(pageUrl ? [meta('property', 'og:url', pageUrl)] : []),
    ...(image
      ? [
          meta('property', 'og:image', image),
          meta('property', 'og:image:type', 'image/png'),
          meta('property', 'og:image:width', String(site.image.width)),
          meta('property', 'og:image:height', String(site.image.height)),
          meta('property', 'og:image:alt', site.image.alt),
          meta('name', 'twitter:image', image),
          meta('name', 'twitter:image:alt', site.image.alt),
        ]
      : []),
    meta('name', 'twitter:card', image ? 'summary_large_image' : 'summary'),
    meta('name', 'twitter:title', site.title),
    meta('name', 'twitter:description', site.description),
    {
      tag: 'script',
      attrs: { type: 'application/ld+json' },
      children: structuredData(siteUrl),
      injectTo: 'head',
    },
  ]
}

/**
 * Pages stay crawlable even when they are noindex: a crawler blocked by
 * robots.txt never sees the noindex tag, and link previews need the page.
 */
export function robotsTxt(siteUrl: string | undefined, indexable: boolean) {
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    ...(siteUrl && indexable ? ['', `Sitemap: ${siteUrl}/sitemap.xml`] : []),
    '',
  ].join('\n')
}

export function sitemapXml(siteUrl: string) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${siteUrl}/</loc>
  </url>
</urlset>
`
}

/**
 * Adds SEO metadata, robots.txt and sitemap.xml to the build. Fonts are not
 * preloaded on purpose: on slow links the preload competes with the app's
 * JavaScript and delayed first paint by ~270 ms, to save a negligible swap.
 */
export function siteMetadata(env: SiteEnv = process.env): Plugin {
  const siteUrl = resolveSiteUrl(env)
  const indexable = isIndexable(env)
  return {
    name: 'site-metadata',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        return {
          html: html.replace(
            /<title>[^<]*<\/title>/,
            `<title>${site.title}</title>`,
          ),
          tags: headTags({ siteUrl, indexable }),
        }
      },
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'robots.txt',
        source: robotsTxt(siteUrl, indexable),
      })
      if (siteUrl && indexable)
        this.emitFile({
          type: 'asset',
          fileName: 'sitemap.xml',
          source: sitemapXml(siteUrl),
        })
    },
  }
}
