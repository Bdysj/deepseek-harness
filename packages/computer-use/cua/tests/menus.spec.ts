/** Menu rows of both desktop systems, and element references across changed views. */
import { expect, it } from 'vitest'
import { followElement } from '../src/batch.ts'
import { findMenuItem, listMenu, readMenus } from '../src/menus.ts'

it('reads nested macOS menus without the Apple menu, separators or window rows', () => {
  const { menus, open } = readMenus([
    '- [0] AXWindow "Draft"', '  - [1] AXButton "File"',
    '- [6] AXMenuBar expanded=false id="_NS:834"', '  - [7] AXMenuBarItem "Apple"', '    - [8] AXMenu', '      - [9] AXMenuItem "Recent.pdf"',
    '  - [20] AXMenuBarItem expanded=false "View"', '    - [21] AXMenu', '      - AXMenuItem disabled expanded=false',
    '      - [23] AXMenuItem "Zoom \\"in\\""', '      - [24] AXMenuItem "Sort by"', '        - [25] AXMenu', '          - [26] AXMenuItem "Name"',
  ].join('\n'))
  expect(open).toEqual([])
  expect(menus.map(entry => entry.title)).toEqual(['View'])
  expect(listMenu(menus[0]!.items, 100)).toEqual({ items: ['Zoom "in"', { title: 'Sort by', submenu: true }], truncated: false })
  expect(listMenu(menus[0]!.items, 14)).toEqual({ items: ['Zoom "in"'], truncated: true })
  expect(menus[0]!.items[1]!.items[0]).toMatchObject({ id: '26', title: 'Name' })
})

it('reads the Windows menu bar without the title-bar menu, and a menu that opened elsewhere', () => {
  const { menus, open } = readMenus('- [1] MenuBar automationId="SystemMenuBar"\n  - [2] MenuItem "System"\n'
    + '- [3] MenuBar "Application"\n  - [4] MenuItem "File"\n- [5] Menu "File"\n  - [6] MenuItem "Exit"')
  expect(menus.map(entry => entry.title)).toEqual(['File'])
  expect(open.map(entry => entry.id)).toEqual(['6'])
})

it('recognizes Windows submenus whose items do not exist yet', () => {
  const { menus } = readMenus('- [3] MenuBar automationId="MenuBar"\n  - [4] MenuItem expanded=false "File" automationId="File"\n  - [5] MenuItem "About expanded=false"')
  expect(listMenu(menus, 100).items).toEqual([{ title: 'File', submenu: true }, 'About expanded=false'])
})

it('matches titles by text and refuses to choose between equal ones', () => {
  const entry = (title: string) => ({ id: title, title, enabled: true, submenu: false, items: [] })
  expect(findMenuItem([entry('Save…'), entry('Print')], 'save')?.title).toBe('Save…')
  expect(findMenuItem([entry('Save…'), entry('Save')], 'Save')?.title).toBe('Save')
  expect(findMenuItem([entry('Save…'), entry('Save')], 'SAVE')).toBeUndefined()
})

it('follows a control whose native id moved, and stops when it is ambiguous or gone', () => {
  const before = '- [1] Edit "Name" = "a"\n- [2] Button "Add"\n- [3] Button "Row"\n- [4] Button "Row"'
  expect(followElement(before, before, '4')).toBe('4')
  expect(followElement(before, '- [1] Text "New"\n- [2] Edit focused "Name" = "b"\n- [3] Button "Add"', '1')).toBe('2')
  expect(followElement(before, before.replace('"a"', '"changed"'), '4')).toBe('4')
  expect(followElement(before, '- [9] Text "New"\n' + before, '4')).toBeUndefined()
  expect(followElement(before, '- [1] Edit "Name" = "a"', '2')).toBeUndefined()
})
