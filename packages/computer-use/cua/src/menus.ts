/** Read application menus from native UIA/AX rows. */

/** One command or submenu. An item without an id cannot be used now. */
export interface MenuItem {
  readonly id: string | undefined
  readonly title: string
  readonly enabled: boolean
  /** The item opens further items. Windows creates those only while the item is expanded. */
  readonly submenu: boolean
  readonly items: MenuItem[]
}

const row = /^(\s*)- (?:\[([^\]]+)\] )?(\w+)\b(.*)$/u
const bar = new Set(['AXMenuBar', 'MenuBar'])
const item = new Set(['AXMenuBarItem', 'AXMenuItem', 'MenuItem'])
const container = new Set(['AXMenu', 'Menu'])

/**
 * Collect the menu bar of an application, and menus that opened outside it.
 * The Apple menu is left out: it lists recent files of every application and controls the whole computer.
 * The window menu of the Windows title bar is left out because the window buttons cover it.
 * @param tree - Native rows read with expanded menus.
 * @returns Top-level menus, then the items of menus that are open elsewhere in the window.
 */
export function readMenus(tree: string): { menus: MenuItem[]; open: MenuItem[] } {
  const menus: MenuItem[] = [], open: MenuItem[] = []
  const parents: { depth: number; items: MenuItem[] | undefined }[] = []
  for (const line of tree.split('\n')) {
    const [, indent, id, type, rest] = row.exec(line) ?? []
    if (indent === undefined || type === undefined || rest === undefined) continue
    const depth = indent.length
    while ((parents.at(-1)?.depth ?? -1) >= depth) parents.pop()
    const parent = parents.at(-1)
    if (bar.has(type)) parents.push({ depth, items: rest.includes('automationId="SystemMenuBar"') ? undefined : menus })
    else if (container.has(type)) parents.push({ depth, items: parent ? parent.items : open })
    else if (item.has(type) && parent) {
      const quoted = /(?:^|\s)("(?:\\.|[^"\\])*")/u.exec(rest)?.[1]
      const title: unknown = quoted === undefined ? '' : JSON.parse(quoted)
      if (typeof title !== 'string' || !title) { parents.push({ depth, items: undefined }); continue }
      if (parent.items === menus && type === 'AXMenuBarItem' && title === 'Apple') { parents.push({ depth, items: undefined }); continue }
      const entry: MenuItem = { id, title, enabled: id !== undefined && !/^ disabled\b/u.test(rest),
        // Windows reports this state only for submenus, and macOS for every item.
        submenu: type === 'MenuItem' && /^[^"]* expanded=/u.test(rest), items: [] }
      parent.items?.push(entry)
      parents.push({ depth, items: parent.items && entry.items })
    }
  }
  return { menus, open }
}

/** A title, or the title with what distinguishes it from a command that can be chosen now. */
export type ListedMenuItem = string | { title: string; disabled?: true; submenu?: true }

const normalized = (title: string) => title.normalize('NFC').trim().replace(/\s*(?:…|\.{3})$/u, '').toLowerCase()

/**
 * Match a title without regard to case or a trailing ellipsis.
 * @param items - Items of one menu.
 * @param title - Requested title.
 * @returns The first exact match, otherwise the only match.
 */
export function findMenuItem(items: readonly MenuItem[], title: string): MenuItem | undefined {
  const matches = items.filter(entry => normalized(entry.title) === normalized(title))
  return matches.find(entry => entry.title === title) ?? (matches.length === 1 ? matches[0] : undefined)
}

/**
 * Name the items of one menu within a character budget.
 * @param items - Items of one menu.
 * @param max - Character budget of the titles.
 * @returns Titles in menu order, with unavailable items and submenus marked.
 */
export function listMenu(items: readonly MenuItem[], max: number): { items: ListedMenuItem[]; truncated: boolean } {
  const listed: ListedMenuItem[] = []
  let length = 0
  for (const entry of items) {
    length += entry.title.length + 4
    if (length > max) return { items: listed, truncated: true }
    const submenu = entry.submenu || entry.items.length > 0
    listed.push(entry.enabled && !submenu ? entry.title
      : { title: entry.title, ...!entry.enabled && { disabled: true as const }, ...submenu && { submenu: true as const } })
  }
  return { items: listed, truncated: false }
}
