// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { chartData, Chart } from '../src/client/visual/Chart.tsx'
import { target } from '../src/client/visual/targets.ts'
import { videoId } from '../src/client/visual/Remote.tsx'
import { previewUrl } from '../src/client/visual/decorate.tsx'

afterEach(cleanup)

it.each(['line', 'bar', 'pie'])('draws a %s series with original values', (type) => {
  const chart = chartData(JSON.stringify({ type, x: ['A', 'B'], series: [{ name: 'Scores', data: [4, 6] }] }))
  if (!chart) throw new Error('missing chart')
  const view = render(<Chart data={chart} />)
  expect(view.getByRole('img').querySelectorAll('title')).toHaveLength(2)
  expect(view.getByRole('img').textContent).toContain('B · 6')
})

it.each([
  ['pie', [-1, 3]], ['pie', [0, 0]], ['bar', [1]], ['line', [1e17, 1]], ['freeform', [1, 3]],
])('falls back to source for unsupported %s data %j', (type, data) => {
  expect(chartData(JSON.stringify({ type, x: ['A', 'B'], series: [{ name: 'Scores', data }] }))).toBeUndefined()
})

it('limits diagram series and rejects embedded markup as chart instructions', () => {
  expect(chartData('<script>foo()</script>')).toBeUndefined()
  const series = Array.from({ length: 9 }, () => ({ name: 'Visits', data: [1] }))
  expect(chartData(JSON.stringify({ type: 'line', x: [1], series }))).toBeUndefined()
})

it.each(['https://youtu.be/ABcD123_4-5?list=abc', 'https://www.youtube.com/watch?v=ABcD123_4-5',
  'https://m.youtube.com/shorts/ABcD123_4-5'])('isolates the video ID from %s', (value) => {
  expect(videoId(new URL(value))).toBe('ABcD123_4-5')
})

it.each(['https://notyoutube.com/watch?v=ABcD123_4-5', 'https://youtu.be/ABcD123_4-5/more',
  'https://youtube.com/watch?v=too-short'])('does not embed %s', (value) => {
  expect(videoId(new URL(value))).toBeUndefined()
})

it.each(['javascript:void(0)', 'https://user@example.org', 'https://127.0.0.1', 'https://[::1]', 'https://server.lan',
  'http://example.org', 'https://example.org:8443'])('does not request metadata for %s', (value) => {
  expect(previewUrl(value)).toBeUndefined()
})

it('reads Chart.js labels and named datasets without running chart options', () => {
  const data = { labels: ['一月', '二月', '三月', '四月'], datasets: [{ label: '销售额', data: [12, 25, 18, 36] }] }
  expect(chartData(JSON.stringify({ type: 'bar', data }))).toEqual({
    type: 'bar', x: data.labels, series: [{ name: '销售额', data: [12, 25, 18, 36] }],
  })
  expect(chartData(JSON.stringify({ type: 'line', data: { ...data, labels: ['one'] } }))).toBeUndefined()
})

it.each([
  ['https://www.google.com/maps/search/?api=1&query=Petronas+Twin+Towers+KLCC', 'Petronas Twin Towers KLCC'],
  ['https://map.baidu.com/search/上海外滩', '上海外滩'],
  ['https://apis.map.qq.com/uri/v1/marker?title=深圳湾', '深圳湾'],
  ['https://uri.amap.com/marker?name=上海', '上海'],
])('labels the map location in %s', (value, place) => {
  expect(target(value)).toMatchObject({ kind: 'map', place })
})

it.each([
  ['https://www.bilibili.com/video/BV1GJ411x7h7', 'video'],
  ['https://www.youtube.com/watch?v=ABcD123_4-5', 'video'],
  ['https://www.tiktok.com/@name/video/123', 'video'],
  ['https://v.douyin.com/123456/', 'video'],
  ['https://x.com/author/status/123', 'post'],
  ['https://www.instagram.com/p/1234/', 'post'],
  ['https://www.xiaohongshu.com/explore/abcd', 'post'],
  ['https://example.com/animation.mp4?at=3', 'direct'],
])('classifies the source of %s without fetching the URL', (value, kind) => {
  expect(target(value)?.kind).toBe(kind)
})

it.each(['https://example.com/?q=maps.google.com', 'https://www.google.com/search?q=maps',
  'https://youtube.com.example.com/watch?v=ABcD123_4-5', 'https://map.baidu.com.invalid/'])('preserves ordinary link %s', (value) => {
  expect(target(value)).toBeUndefined()
})

it('does not confuse provider offsets or map viewport centers with GPS positions', () => {
  expect(target('https://apis.map.qq.com/uri/v1/marker?title=深圳湾&coord=22.50,113.95')?.gps).toBe('GCJ-02  22.5, 113.95')
  expect(target('https://uri.amap.com/marker?position=121,31&name=test')?.gps).toBe('')
  expect(target('https://maps.google.com/?q=3.1579,101.7116')?.gps).toBe('GPS  3.1579, 101.7116')
  expect(target('https://maps.google.com/?q=200,300')?.gps).toBe('')
  expect(target('https://www.google.com/maps/place/KLCC/@3.16,101.7,14z')?.gps).toBe('')
  expect(previewUrl('https://example.com/watch?access_token=sensitive')).toBeUndefined()
})
