/** Local display preferences and transient launcher timing. */
export interface Preferences {
  mode: 'auto' | 'always' | 'manual'
  threshold: number
  preview: boolean
  notify: boolean
}

/** Device defaults until the user changes the sidebar settings. */
export const defaults: Preferences = { mode: 'auto', threshold: 2, preview: true, notify: true }
const key = 'dsh.mission-control.v1'

/** Read the local sidebar preference.
 * @returns Validated device preferences or their defaults.
 */
export function readPreferences(): Preferences {
  try {
    const value: Partial<Preferences> | null = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (!value) return defaults
    const n = value.threshold
    return {
      mode: value.mode === 'always' || value.mode === 'manual' ? value.mode : 'auto',
      threshold: n && Number.isInteger(n) && n >= 2 && n <= 10 ? n : defaults.threshold,
      preview: value.preview !== false,
      notify: value.notify !== false,
    }
  } catch (_error) {
    // Storage policy or malformed preferences must not prevent navigation.
    return defaults
  }
}

/** Save display choices for this device.
 * @param value - Current device choices.
 * @returns Whether the write succeeded.
 */
export function persist(value: Preferences): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch (_error) {
    // The settings row reports that this change is in memory only.
    return false
  }
}

/** A single deadline per threshold crossing. Streaming updates never postpone it. */
export class Visibility {
  private timer: ReturnType<typeof setTimeout> | undefined
  private scheduled: boolean | undefined
  private visible = false
  private participated = false

  constructor(private readonly publish: (visible: boolean) => void) {}

  /** Reconcile the pending show or hide timer with the latest state.
   * @param prefs - Local display preferences.
   * @param count - Active independent conversations.
   * @param attention - A background request needs input.
   * @param unread - An unread completion is available.
   * @param open - The overview is the current panel.
   */
  update(prefs: Preferences, count: number, attention: boolean, unread: boolean, open: boolean): void {
    if (prefs.mode !== 'auto') {
      this.participated = false
      this.set(prefs.mode === 'always')
    } else if (attention && prefs.notify) {
      this.set(true)
    } else if (count >= prefs.threshold) {
      this.after(true, 5000)
    } else if (this.visible && (open || (this.participated && unread))) {
      this.dispose()
    } else {
      this.after(false, 30000)
    }
  }

  /** Cancel any pending transition. */
  dispose(): void {
    clearTimeout(this.timer)
    this.scheduled = undefined
  }

  private after(show: boolean, ms: number): void {
    if (this.scheduled === show) return
    this.dispose()
    if (this.visible === show) return
    this.scheduled = show
    this.timer = setTimeout(() => { this.set(show) }, ms)
  }

  private set(show: boolean): void {
    this.dispose()
    this.participated = show
    if (this.visible === show) return
    this.visible = show
    this.publish(show)
  }
}
