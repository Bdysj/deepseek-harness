import { Readable } from 'node:stream'
import { Context } from '@deepseek-ai/cordis'
import { expect, it, onTestFinished, vi } from 'vitest'
import { LinkPreview, pageInfo, publicLink } from '../src/link-preview.ts'

it.each(['https://[::1]', 'http://localhost', 'https://127.1', 'https://2130706433', 'https://example.org:42',
  'https://user:pass@example.org', 'https://intranet.local', 'file:///x', 'https://example.org/?%74oken=123',
  'https://example.org/?truncated=%', 'https://example.org/?password=abc'])('refuses %s before resolving DNS', (link) => {
  expect(publicLink(link)).toBeUndefined()
})

it('extracts text and a thumbnail only from the bounded head', () => {
  expect(publicLink('https://example.org/demo#fragment')?.href).toBe('https://example.org/demo')
  expect(pageInfo('<title>X</title><meta property="og:title" content="A &amp; B"><meta property="og:image" content="a.png"><body><meta name="description" content="ignored">'))
    .toEqual({ title: 'A & B', description: undefined, cover: 'a.png' })
})

const network = vi.hoisted(() => ({
  lookup: vi.fn<(hostname: string) => Promise<Array<{ address: string }>>>(),
  request: vi.fn<(options: { hostname: string; servername: string }, receive: (response: Readable) => void) => object>(),
}))

vi.mock('node:dns/promises', async original => ({ ...await original<typeof import('node:dns/promises')>(), lookup: network.lookup }))
vi.mock('node:https', async original => ({ ...await original<typeof import('node:https')>(), request: network.request }))

async function mount() {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  let handler: ((request: Request) => Promise<Response>) | undefined
  ctx.provide('connection', { fetch: {
    register: (registered: { fetch: (request: Request) => Promise<Response> }) => {
      handler = registered.fetch
      return () => {}
    },
  } } as never)
  await ctx.plugin(LinkPreview).await()
  network.lookup.mockReset().mockResolvedValue([{ address: '93.184.216.34' }])
  network.request.mockReset()
  return async (body: string) => {
    if (!handler) throw new Error('Preview route not registered')
    return handler(new Request('https://localhost/api/link-preview', {
      method: 'POST', body, headers: { 'X-DSH-Link-Preview': '1' },
    }))
  }
}

function respond(body: string, type: string, redirect?: string) {
  network.request.mockImplementationOnce((_options, receive) => ({
    on: vi.fn(),
    end: () => {
      receive(Object.assign(Readable.from([Buffer.from(body)]), {
        statusCode: redirect ? 302 : 200,
        headers: { 'content-type': type, location: redirect },
      }))
    },
  }))
}

it('pins each connection to a verified address and returns only bounded page metadata', async () => {
  const preview = await mount()
  respond('<title>Flower</title><meta property="og:image" content="/garden.jpg"><body>private body', 'text/html')
  respond('jpeg', 'image/jpeg')
  const result = await preview('https://example.org/demo')
  expect(await result.json()).toEqual({ title: 'Flower', description: '', cover: 'data:image/jpeg;base64,anBlZw==' })
  expect(network.lookup).toHaveBeenCalledTimes(2)
  expect(network.request.mock.calls[0]?.[0]).toMatchObject({ hostname: '93.184.216.34', servername: 'example.org' })
  expect(result.headers.get('cache-control')).toBe('no-store')
})

it('checks redirects before making another request', async () => {
  const preview = await mount()
  respond('', 'text/html', 'https://redirect.example.org/')
  network.lookup.mockResolvedValueOnce([{ address: '93.184.216.34' }]).mockResolvedValueOnce([{ address: '192.168.1.2' }])
  expect((await preview('https://example.org/demo')).status).toBe(422)
  expect(network.request).toHaveBeenCalledTimes(1)
})

it('keeps the video title without accepting an active thumbnail', async () => {
  const preview = await mount()
  respond(JSON.stringify({ title: 'Bloom', author_name: 'Gardener', thumbnail_url: 'https://example.org/a' }), 'application/json')
  respond('<svg/>', 'image/svg+xml')
  expect(await (await preview('yt:ABcD123_4-5')).json()).toEqual({ title: 'Bloom', description: 'Gardener' })
  expect(network.request.mock.calls[0]?.[0].servername).toBe('www.youtube.com')
})

it('reads public Bilibili cards and upgrades the thumbnail address to HTTPS', async () => {
  const preview = await mount()
  respond(JSON.stringify({ data: { BV1GJ411x7h7: {
    title: 'Demo', pic: 'http://i1.hdslb.com/card.jpg', owner: { name: 'Garden' }, duration: 213,
  } } }), 'application/json')
  respond('preview', 'image/jpeg')
  const response = await preview('https://www.bilibili.com/video/BV1GJ411x7h7')
  expect(await response.json()).toMatchObject({ duration: 213, title: 'Demo', cover: 'data:image/jpeg;base64,cHJldmlldw==' })
  expect(network.request.mock.calls[1]?.[0].servername).toBe('i1.hdslb.com')
})

it('keeps the original page as a metadata fallback when a service has no card', async () => {
  const preview = await mount()
  respond('{}', 'application/json')
  respond('<meta name="twitter:image" content="/poster.webp"><title>Video</title><meta property="video:duration" content="90">', 'text/html')
  respond('image', 'image/webp')
  expect(await (await preview('https://vimeo.com/1234')).json()).toMatchObject({ duration: 90, title: 'Video' })
})

it('recognizes a JSON-LD thumbnail and ISO duration', () => {
  const info = { thumbnailUrl: ['https://example.org/thumb.png'], duration: 'PT1H2M5S', name: 'Demo' }
  expect(pageInfo('<script type="application/ld+json">' + JSON.stringify(info) + '</script>'))
    .toMatchObject({ title: 'Demo', duration: 3725, cover: info.thumbnailUrl[0] })
})
