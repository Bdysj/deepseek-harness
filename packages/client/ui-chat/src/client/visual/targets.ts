/** Route only known media paths and map providers. URLs stay out of the rendered labels. */
type Link = { kind: 'video' | 'post' | 'map' | 'direct'; site: string; place?: string; address?: string; gps?: string; frame?: string }

function part(value: string): string {
  try { return decodeURIComponent(value.replaceAll('+', ' ')).slice(0, 150) } catch { return '' }
}

/**
 * Identify an eligible video, social post or location before fetching any metadata.
 * @param value - Original link.
 * @returns Local presentation and any known player address.
 */
export function target(value: string): Link | undefined {
  if (!URL.canParse(value) || value.length > 2048) return
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return
  const host = url.hostname.replace(/^(?:www|m|mobile)\./u, '')
  const path = url.pathname
  const get = (name: string) => url.searchParams.get(name)?.trim().slice(0, 150)
  const google = (/^google\.(?:com|[a-z]{2}|com\.[a-z]{2}|co\.[a-z]{2})$/u.test(host) && /^\/maps(?:\/|$)/u.test(path))
    || /^(?:maps\.google\.com|maps\.app\.goo\.gl)$/u.test(host) || (host === 'goo.gl' && path.startsWith('/maps/'))
  const baidu = /^(?:map|api\.map|j\.map)\.baidu\.com$/u.test(host)
  const qq = /^(?:map|apis\.map|mapurl)\.qq\.com$/u.test(host)
  const amap = /^(?:amap\.com|uri\.amap\.com|surl\.amap\.com)$/u.test(host)
  const apple = host === 'maps.apple.com'
  if (google || baidu || qq || amap || apple) {
    const site = google ? 'Google Maps' : baidu ? '百度地图' : qq ? '腾讯地图' : amap ? '高德地图' : 'Apple Maps'
    const place = get('query') || get('q') || get('title') || get('name') || get('keyword') || get('wd')
      || get('address') || get('destination') || get('to') || get('location') || get('coord') || get('center') || get('ll')
      || part(/^\/(?:maps\/)?(?:place|search|dir)\/([^/]+)/iu.exec(path)?.[1] ?? '')
      || part(/\/@(-?[\d.]+,-?[\d.]+)/u.exec(path)?.[1] ?? '')
    const address = get('address') || get('addr')
    const point = get('coord') || get('location') || get('ll') || get('query') || get('q') || ''
    const match = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/u.exec(point)
    const reverse = amap || (baidu && !get('location'))
    const lat = Number(match?.[reverse ? 2 : 1])
    const lng = Number(match?.[reverse ? 1 : 2])
    const unit = baidu ? 'BD-09' : qq || amap ? 'GCJ-02' : 'GPS'
    const gps = Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? unit + '  ' + String(lat) + ', ' + String(lng) : ''
    const details = { address: address ?? '', gps }
    if (place && google) return { kind: 'map', site, place, ...details, frame: 'https://www.google.com/maps?output=embed&q=' + encodeURIComponent(place) }
    return { kind: 'map', site, place, ...details, frame: value }
  }
  if (host === 'youtube.com' || host === 'youtu.be' || host === 'youtube-nocookie.com') {
    const id = host === 'youtu.be' ? path.slice(1) : path === '/watch' ? get('v') : /^\/(?:shorts|embed|live)\/([\w-]{11})\/?$/u.exec(path)?.[1]
    if (id && /^[\w-]{11}$/u.test(id)) return { kind: 'video', site: 'YouTube', frame: 'https://www.youtube-nocookie.com/embed/' + id }
  }
  if (host === 'bilibili.com') {
    const id = /^\/video\/(BV[\w]{10}|av\d+)(?:\/|$)/iu.exec(path)?.[1]
    if (id) return { kind: 'video', site: 'Bilibili', frame: 'https://player.bilibili.com/player.html?autoplay=0&'
      + (id.startsWith('av') ? 'aid=' + id.slice(2) : 'bvid=' + id) + '&page=' + (/^\d+$/u.test(get('p') ?? '') ? get('p') ?? '1' : '1') }
  }
  if (host === 'vimeo.com' && /^\/\d+\/?$/u.test(path)) {
    return { kind: 'video', site: 'Vimeo', frame: 'https://player.vimeo.com/video/' + path.slice(1) }
  }
  if (/\.(?:webm|mp4|m4v|mov)$/iu.test(path)) return { kind: 'direct', site: host }
  for (const [domain, route, site, kind] of sites) {
    if ((host === domain || host.endsWith('.' + domain)) && route.test(path)) return { site, kind }
  }
}

const sites = [
  ['b23.tv', /^\/.+/u, 'Bilibili', 'video'],
  ['bilibili.com', /^\/(?:bangumi|cheese|festival)\//u, 'Bilibili', 'video'],
  ['bilibili.com', /^\/(?:opus|read|dynamic|\d+)/u, 'Bilibili', 'post'],
  ['tiktok.com', /^\/(?:@[^/]+\/(?:video|photo)\/|t\/|[\w-]+\/?$)/u, 'TikTok', 'video'],
  ['douyin.com', /^\/(?:video|share|[\w-]+)\//u, '抖音', 'video'],
  ['kuaishou.com', /^\/.+/u, '快手', 'video'],
  ['instagram.com', /^\/(?:reel|reels|tv)\//u, 'Instagram', 'video'],
  ['instagram.com', /^\/p\//u, 'Instagram', 'post'],
  ['facebook.com', /(?:\/watch|\/videos\/|\/reel\/)/u, 'Facebook', 'video'],
  ['facebook.com', /\/(?:posts|share|permalink|photo)/u, 'Facebook', 'post'],
  ['fb.watch', /^\/.+/u, 'Facebook', 'video'],
  ['x.com', /\/status(?:es)?\//u, 'X', 'post'],
  ['twitter.com', /\/status(?:es)?\//u, 'X', 'post'],
  ['threads.net', /\/post\//u, 'Threads', 'post'],
  ['threads.com', /\/post\//u, 'Threads', 'post'],
  ['reddit.com', /\/(?:comments|s)\//u, 'Reddit', 'post'],
  ['linkedin.com', /^\/(?:posts|feed\/update)\//u, 'LinkedIn', 'post'],
  ['weibo.com', /^\/.+/u, '微博', 'post'],
  ['weibo.cn', /^\/.+/u, '微博', 'post'],
  ['xiaohongshu.com', /^\/(?:explore|discovery|search_result)\//u, '小红书', 'post'],
  ['xhslink.com', /^\/.+/u, '小红书', 'post'],
  ['mp.weixin.qq.com', /^\/s/u, '微信', 'post'],
  ['zhihu.com', /\/(?:question|p|answer)\//u, '知乎', 'post'],
  ['v.qq.com', /^\/.+/u, '腾讯视频', 'video'],
  ['youku.com', /^\/.+/u, '优酷', 'video'],
  ['iqiyi.com', /^\/.+/u, '爱奇艺', 'video'],
  ['dailymotion.com', /^\/video\//u, 'Dailymotion', 'video'],
  ['twitch.tv', /^\/.+/u, 'Twitch', 'video'],
] as const
