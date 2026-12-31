/**
 * Adapted from Freefall 548a0099, clients/windows/src/background.rs
 * (normalize_newlines, readback_compare and replaced_selection).
 * Copyright (c) 2026 Freefall contributors. MIT, see ../assets/Freefall-LICENSE.txt.
 */

/** Compare the same field after native input without changing the submitted text.
 * @param before Original value.
 * @param selected Original selected text or empty for insertion.
 * @param typed Text dispatched to the control.
 * @param after Value read from the same element after dispatch.
 * @returns True for a single matching insertion or replacement at a character boundary.
 */
export function replacedSelection(before: string, selected: string, typed: string, after: string): boolean {
  const normalize = (text: string) => text.replace(/\r\n?/gu, '\n')
  const compare = (text: string) => normalize(text.endsWith('\r') ? text.slice(0, -1) : text)
  before = compare(before)
  after = compare(after)
  selected = normalize(selected)
  typed = normalize(typed)
  if (after === before || selected.length > before.length || after.length + selected.length !== before.length + typed.length) return false
  let prefix = 0
  while (prefix < before.length && before[prefix] === after[prefix]) prefix++
  // Suffix equality is monotone up to the common prefix. Find its earliest possible start once.
  let start = before.length - selected.length
  while (start > 0 && before[start + selected.length - 1] === after[start + typed.length - 1]) start--
  for (let k = start; k <= prefix; k++) {
    if (k && /[\uDC00-\uDFFF]/u.test(before[k] ?? '')) continue
    if (before.startsWith(selected, k) && after.startsWith(typed, k)) return true
  }
  return false
}

/** Extract a UIA or macOS AX text row, keeping JSON-quoted content separate from control attributes.
 * @param tree Native accessibility text.
 * @param id Requested element, or the currently focused edit if absent.
 * @returns The stable element and its readable value when available.
 */
export function fieldValue(tree: string, id?: string) {
  const editable = /^\s*- \[[^\]]+\] (?:Edit|Document|ComboBox|AXTextField|AXTextArea|AXComboBox)\b/u
  for (const line of tree.split('\n')) {
    if (!editable.test(line)) continue
    const row = /^\s*- \[([^\]]+)\] \w+\b([^"]*?)(?:"(?:\\.|[^"\\])*")?(?: = | value=)("(?:\\.|[^"\\])*")(.*)$/u.exec(line)
    if (!row) continue
    const [, element, flags, encoded, attributes] = row
    if (!element || !encoded || (id ? element !== id : !flags?.includes(' focused'))) continue
    const selection = attributes && / selection=\[(\d+),(\d+)\]/u.exec(attributes)
    let value: unknown
    try { value = JSON.parse(encoded) } catch (error) {
      if (error instanceof SyntaxError) continue
      throw error
    }
    if (typeof value !== 'string') continue
    const start = Number(selection?.[1] ?? 0)
    return { id: element, value, selected: value.slice(start, start + Number(selection?.[2] ?? 0)) }
  }
  return undefined
}
