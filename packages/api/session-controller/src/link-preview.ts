/**
 * Owner-triggered public page covers. Only text fields and bounded raster bytes
 * leave this service. A fresh socket pins the checked address on each hop.
 */
import { lookup } from 'node:dns/promises'
import { request } from 'node:https'
import { isIP } from 'node:net'
import type { Context } from '@deepseek-ai/cordis'
import ipaddr from 'ipaddr.js'
import { parse, type DefaultTreeAdapterMap } from 'parse5'

/**
 * Screen the URL before resolving a host or following a redirect.
 * @param value - Absolute remote address.
 * @returns Eligible HTTPS target without its fragment, pending DNS checks.
 */
export function publicLink(value: string): URL | undefined {
  if (value.length > 2048 || !URL.canParse(value)) return
  const url = new URL(value)
  let search: string
  try { search = decodeURIComponent(url.search) }
  catch { return undefined } // Malformed query strings cannot be screened.
  if (url.protocol !== 'https:' || url.port || url.username || url.password || !url.hostname.includes('.')
    || isIP(url.hostname) || /\.(?:local|localhost|test|invalid|internal|home|lan|arpa)\.?$/iu.test(url.hostname)
    || /(?:token|passw|secret|session|auth|key|sign|credential|code=)/iu.test(search)) return
  url.hash = ''
  return url
}

function checked(value: string): URL {
  const url = publicLink(value)
  if (!url) throw new Error('Unsupported target')
  return url
}

interface Page {
  url: URL
  bytes: Buffer
  type: string
}

async function load(url: URL, image: boolean, signal: AbortSignal, redirects = 2): Promise<Page> {
  signal.throwIfAborted()
  const addresses = await lookup(url.hostname, { all: true, family: 4 })
  signal.throwIfAborted()
  const first = addresses[0]
  if (!first || addresses.some(item => ipaddr.process(item.address).range() !== 'unicast')) throw new Error('Private address')
  return new Promise((resolve, reject) => {
    const req = request({
      hostname: first.address, servername: url.hostname, agent: false,
      path: url.pathname + url.search, signal,
      headers: { Host: url.hostname, 'User-Agent': 'DeepSeekHarness/1.0 (user-requested link preview)',
        Accept: image ? 'image/*' : 'text/html, application/json', 'Accept-Encoding': 'identity' },
    }, (response) => {
      const status = response.statusCode ?? 0
      response.on('error', reject)
      if (status >= 300 && status < 400 && response.headers.location && redirects > 0) {
        response.destroy()
        try {
          resolve(load(checked(new URL(response.headers.location, url).href), image, signal, redirects - 1))
        } catch (error) {
          reject(error instanceof Error ? error : new Error('Bad redirect'))
        }
        return
      }
      const type = response.headers['content-type']?.split(';')[0]?.trim().toLowerCase() ?? ''
      if (status !== 200 || !(image ? /^image\/(?:jpeg|webp|png)$/u.test(type) : ['text/html', 'application/json'].includes(type))) {
        reject(new Error('Unexpected content'))
        response.destroy()
        return
      }
      const limit = image ? 768 * 1024 : 128 * 1024
      const parts: Buffer[] = []
      let length = 0
      response.on('data', (part: Buffer) => {
        parts.push(part)
        length += part.length
        if (length > limit) {
          if (image) reject(new Error('Cover too large'))
          else resolve({ url, type, bytes: Buffer.concat(parts, limit) })
          response.destroy()
        }
      })
      response.on('end', () => { resolve({ url, type, bytes: Buffer.concat(parts) }) })
    })
    req.on('error', reject)
    req.end()
  })
}

/**
 * Read the first title, description and cover in the page head.
 * @param source - Bounded HTML response.
 * @returns Text fields and a candidate thumbnail URL.
 */
export function pageInfo(source: string): {
  title: string | undefined
  description: string | undefined
  cover: string | undefined
  duration?: number | undefined
} {
  const head = source.split(/<\/head\s*>|<body[\s>]/iu, 1)[0] ?? ''
  const doc = parse(head)
  const fields = new Map<string, string>()
  function visit(node: DefaultTreeAdapterMap['node'], depth: number) {
    if (depth > 8) return
    if ('tagName' in node && node.tagName === 'meta') {
      const key = node.attrs.find(attr => ['property', 'name', 'itemprop'].includes(attr.name))?.value.toLowerCase()
      const value = node.attrs.find(attr => attr.name === 'content')?.value
      if (key && value && !fields.has(key)) fields.set(key, value)
    }
    if ('tagName' in node && node.tagName === 'link' && node.attrs.some(attr => attr.name === 'rel' && attr.value === 'image_src')) {
      const href = node.attrs.find(attr => attr.name === 'href')?.value
      if (href) fields.set('image_src', href)
    }
    if ('tagName' in node && node.tagName === 'script' && node.attrs.some(attr => attr.value === 'application/ld+json')) {
      const child = node.childNodes[0]
      if (child && 'value' in child && child.value.length < 64000) {
        try {
          const data: unknown = JSON.parse(child.value)
          for (const value of Array.isArray(data) ? data.slice(0, 8) : [data]) {
            const record = object(value)
            for (const key of ['thumbnailUrl', 'name', 'duration', 'image', 'headline']) {
              const entry: unknown = record[key]
              const first: unknown = Array.isArray(entry) ? entry[0] : entry
              const text = typeof first === 'string' ? first : object(first).url
              if (typeof text === 'string' && !fields.has(key)) fields.set(key, text)
            }
          }
        } catch {
          // Malformed optional structured data leaves ordinary meta tags available.
          return
        }
      }
    }
    if ('tagName' in node && node.tagName === 'title') {
      const child = node.childNodes[0]
      if (child && 'value' in child) fields.set('title', child.value)
    }
    if ('childNodes' in node) for (const child of node.childNodes) visit(child, depth + 1)
  }
  visit(doc, 0)
  const first = (...names: string[]) => names.map(name => fields.get(name)?.trim()).find(Boolean)
  const duration = seconds(first('video:duration', 'og:video:duration', 'duration'))
  return {
    title: first('og:title', 'twitter:title', 'headline', 'name', 'title'),
    description: first('og:description', 'twitter:description', 'description', 'author'),
    cover: first('og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src', 'thumbnailUrl',
      'thumbnailurl', 'image', 'image_src'),
    ...(duration ? { duration } : {}),
  }
}

function object(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function seconds(value: unknown): number | undefined {
  if (typeof value !== 'number' && typeof value !== 'string') return
  const iso = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?$/iu.exec(String(value))
  const count = iso ? Number(iso[1] ?? 0) * 3600 + Number(iso[2] ?? 0) * 60 + Number(iso[3] ?? 0) : Number(value)
  return count > 0 && Number.isFinite(count) ? Math.round(count) : undefined
}

function short(value: unknown): string {
  return typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ').slice(0, 180) : ''
}

function metadataEndpoint(url: URL): URL | undefined {
  const host = url.hostname.replace(/^(?:www|m)\./u, '')
  if (host === 'bilibili.com') {
    const id = /^\/video\/(BV\w{10}|av\d+)(?:\/|$)/iu.exec(url.pathname)?.[1]
    if (id) return checked('https://api.bilibili.com/x/article/cards?ids=' + id)
  }
  const source = encodeURIComponent(url.origin + url.pathname)
  if (host === 'vimeo.com') return checked('https://vimeo.com/api/oembed.json?url=' + source)
  if (host === 'tiktok.com') return checked('https://www.tiktok.com/oembed?url=' + source)
  if (host === 'dailymotion.com') return checked('https://www.dailymotion.com/services/oembed?url=' + source)
  return undefined
}

function providerData(bytes: Buffer, bili?: string | null) {
  const info = object(JSON.parse(bytes.toString('utf8')))
  const data = bili ? object(object(info.data)[bili]) : info
  const cover = bili ? data.pic : data.thumbnail_url
  const title = short(data.title)
  if (!title) throw new Error('No public title')
  return {
    title, description: short(bili ? object(data.owner).name : data.author_name),
    cover: typeof cover === 'string' ? cover : undefined, duration: seconds(data.duration),
  }
}

async function metadata(url: URL, signal: AbortSignal) {
  const provider = metadataEndpoint(url)
  if (provider) {
    try {
      const response = await load(provider, false, AbortSignal.any([signal, AbortSignal.timeout(3000)]))
      const meta = providerData(response.bytes, provider.searchParams.get('ids'))
      if (meta.cover) return { meta, base: url }
    } catch {
      // A missing provider response still permits public metadata from the supplied page.
      signal.throwIfAborted()
    }
  }
  const page = await load(url, false, signal)
  return { meta: pageInfo(page.bytes.toString('utf8')), base: page.url }
}

async function preview(request: Request) {
  const input = await request.text()
  const youtube = /^yt:[\w-]{11}$/u.test(input)
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(8500)])
  const id = input.slice(3)
  const url = checked(youtube ? 'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id) : input)
  const { meta, base } = youtube
    ? { meta: providerData((await load(url, false, signal)).bytes), base: url }
    : await metadata(url, signal)
  let cover: string | undefined
  if (meta.cover) {
    try {
      const image = new URL(meta.cover, base)
      if (image.protocol === 'http:') image.protocol = 'https:'
      const picture = await load(checked(image.href), true, signal)
      cover = 'data:' + picture.type + ';base64,' + picture.bytes.toString('base64')
    } catch {
      // Pages with inaccessible thumbnails retain their text.
      cover = undefined
    }
  }
  if (!meta.title && !cover) throw new Error('No metadata')
  const result = { title: short(meta.title), description: short(meta.description), duration: meta.duration, cover }
  return Response.json(result, { headers: { 'Cache-Control': 'no-store' } })
}

/** Authenticated, explicit requests only. */
export const LinkPreview = {
  inject: ['connection'],
  apply(ctx: Context): void {
    let active = 0
    ctx.effect(() => ctx.connection.fetch.register({
      path: '/api/link-preview', methods: ['POST'], requestBody: 'buffered',
      fetch: async (request) => {
        if (request.headers.get('x-dsh-link-preview') !== '1') return new Response(null, { status: 403 })
        if (active >= 4) return new Response(null, { status: 429 })
        active++
        try {
          return await preview(request)
        } catch {
          return new Response(null, { status: 422 })
        } finally {
          active--
        }
      },
    }), 'session-controller: explicit link preview')
  },
}
