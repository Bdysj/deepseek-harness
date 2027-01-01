/** Keep element references valid while the steps of one call change the window. */

const row = /^(\s*)- (?:\[([^\]]+)\] )?(.*)$/u

/** A control without its id, text, focus and selection, which the steps themselves change. */
const signature = (line: string): string | undefined => {
  const [, indent, , body] = row.exec(line) ?? []
  return body === undefined ? undefined : `${indent}${body
    .replace(/ focused\b| selected=\w+| expanded=\w+| selection=(?:\[[^\]]*\]|unavailable)| selectedText="(?:[^"\\]|\\.)*"/gu, '')
    .replace(/(?: = | value=)(?:"(?:\\.|[^"\\])*"|unavailable)/gu, '')}`
}
const signatures = (tree: string) => tree.split('\n').map(line => ({ id: row.exec(line)?.[2], signature: signature(line) }))

/**
 * Find a control of the first view in a later view. Native ids can move to another control when rows appear or disappear.
 * @param before - Native rows of the view that the caller saw.
 * @param after - Native rows of the current view.
 * @param id - Native element id in the first view.
 * @returns The current id, or undefined when the control is gone or cannot be told apart from similar ones.
 */
export function followElement(before: string, after: string, id: string): string | undefined {
  if (before === after) return id
  const old = signatures(before), current = signatures(after)
  const index = old.findIndex(entry => entry.id === id)
  const wanted = old[index]?.signature
  if (wanted === undefined) return undefined
  const same = current.filter(entry => entry.signature === wanted)
  if (old.filter(entry => entry.signature === wanted).length === 1) return same.length === 1 ? same[0]?.id : undefined
  const unchanged = old.length === current.length && old.every((entry, i) => entry.signature === current[i]?.signature)
  return unchanged ? current[index]?.id : undefined
}
