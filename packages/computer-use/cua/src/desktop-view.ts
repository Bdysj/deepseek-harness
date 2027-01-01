/** Select controls from native UIA/AX rows without spending another model call. */
const address = /Address and search bar|Address bar|地址栏|網址列|搜索或输入网址|Smart Search Field|URLBar/iu
const rowId = /^(\s*-?\s*)\[([^\]\n]+)\]/u
const pageStart = /^\s*- \[[^\]]+\] (?:Document|AXWebArea)\b/u
const important = /\b(?:Edit|ComboBox|SearchBox|MenuItem|AXTextField|AXComboBox|AXMenuItem)\b|搜索|搜地点|工具箱|标记|更多|标注|search|toolbox|marker/iu

/** Keep page controls ahead of browser chrome in small observations. Only published IDs become actionable.
 * @param state - Native view before shortening.
 * @param find - Optional literal control text.
 * @param max - Character budget.
 * @param elements - Current alias table.
 * @param before - Earlier view for an action delta.
 * @param scope - Limit candidates to page content, or retain the original tree.
 * @returns Model-visible rows with their completeness flags.
 */
export function excerpt(state: { tree: string; truncated: boolean; hasUnreadableElements?: boolean | undefined },
  find: string | undefined, max: number, elements: Map<string, string>, before?: { tree: string },
  scope?: 'page' | 'all'): {
  tree: string
  filtered: boolean
  truncated: boolean
  unreadable: boolean
  nextView?: string
  includesControls?: boolean
  delta?: boolean
} {
  const lines = state.tree.split('\n')
  const query = find?.toLowerCase()
  const browser = lines.some(line => address.test(line) || line.includes('AXWebArea') || line.includes('automationId="RootWebArea"'))
  const previous = new Set(before?.tree.split('\n'))
  const delta = !!before && !find
  let indent: number | undefined
  const rows = lines.map((line, i) => {
    const depth = line.search(/\S/u)
    if (indent !== undefined && depth >= 0 && depth <= indent) indent = undefined
    if (pageStart.test(line)) indent = depth
    const page = indent !== undefined && !address.test(line)
    const match = query === undefined || line.toLowerCase().includes(query)
    const priority = browser && scope !== 'all' ? (page ? important.test(line) ? 0 : 1 : 2) : 0
    // A page root repeats all page text. In a search it would hide the matching control.
    const bulky = query !== undefined && pageStart.test(line) && line.length > max / 4
    return { line, i, page, match, priority, bulky }
  })
  const automatic = browser && scope === undefined && !find && rows.some(row => row.page && row.priority === 0)
  const selected = rows.filter(({ i, page, match, line }) => {
    if (scope === 'page' && !page) return false
    if (automatic && !page && !/\] (?:AX)?(?:Menu|MenuItem|Dialog|ToolTip|Alert)\b/iu.test(line)) return false
    return match || rows[i - 1]?.match || rows[i + 1]?.match
  })
  const retain = browser && scope !== 'all'
  const candidates = selected.filter(({ line, page, priority }) => !delta || !previous.has(line)
    || (retain && page && (priority === 0 || /\] (?:AX)?(?:Button|Link|Hyperlink|MenuItem)\b/u.test(line))))
  candidates.sort((a, b) => Number(a.bulky) - Number(b.bulky) || Number(b.match) - Number(a.match) || a.priority - b.priority)
  let tree = ''
  let clipped = false
  for (const { line } of candidates) {
    const alias = 'e' + String(elements.size + 1)
    const id = rowId.exec(line)?.[2]
    const row = line.replace(rowId, '$1[' + alias + ']')
    const start = tree.length + (tree ? 1 : 0)
    if (start >= max) { clipped = true; break }
    if (row.length > max - start) clipped = true
    const visible = row.slice(0, max - start)
    if (id && visible.includes('[' + alias + ']')) elements.set(alias, id)
    tree += (tree ? '\n' : '') + visible
  }
  const point = /请点击地图|点击地图添加|click (?:on )?the map/iu.test(tree)
    && /\] (?:AX)?Button\b[^\n]*(?:地图位置|map location)/iu.test(tree)
  const nextView = point
    ? 'If marking is active, click the intended map location element once. Verify the custom marker.'
    : 'Prefer element IDs. Use hover for menus, scope=all for browser controls and screenshots only for missing targets.'
  return {
    tree, ...(delta && { delta: true, ...(retain && { includesControls: true }) }),
    filtered: selected.length !== lines.length,
    truncated: state.truncated || clipped, unreadable: state.hasUnreadableElements === true,
    ...(retain && { nextView }),
  }
}

/** Identify newly visible, non-input evidence. A query typed into a field cannot confirm a search.
 * @param tree - Unshortened native rows.
 * @param expect - Requested visible outcome.
 * @returns Whether an eligible row contains the text.
 */
export function evidence(tree: string, expect: string): boolean {
  const query = expect.trim().toLowerCase()
  return !!query && tree.split('\n').some(line => !address.test(line)
    && !/^\s*- \[[^\]]+\] (?:Edit|ComboBox|AXTextField|AXComboBox|AXTextArea)\b/u.test(line)
    && line.replace(rowId, '').toLowerCase().includes(query))
}
