/** Navigation icon for the Effects Settings page: a four-point sparkle. */
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'

/**
 * @param props - requested square edge from the settings navigation row.
 * @returns the sparkle icon in the current text color.
 */
export function EffectsNavIcon({ size }: PropsRuntime<'settings.section.icon'>) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M7 1.75 8.35 5.4a1 1 0 0 0 .6.6L12.6 7.35 8.95 8.7a1 1 0 0 0-.6.6L7 12.95 5.65 9.3a1 1 0 0 0-.6-.6L1.4 7.35 5.05 6a1 1 0 0 0 .6-.6Z"
        stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"
      />
      <path d="M12.5 10.5v4M10.5 12.5h4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  )
}
