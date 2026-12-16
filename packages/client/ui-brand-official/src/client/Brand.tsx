/** Decorative mark and sidebar name for the bundled fork. */
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import deepshitMark from './assets/deepshit-mark.svg'
import css from './Brand.module.css'

/**
 * Render the mascot next to the identity or greeting text supplied by the host surface.
 * @param props - Host-supplied mark presentation.
 * @returns a decorative image at the requested size.
 */
export function OfficialBrandMark({ size }: Pick<PropsRuntime<'sidebar.brand.mark' | 'conversation.hero.brand.mark'>, 'size'>) {
  return <img src={deepshitMark} width={size} height={size} alt="" />
}

/**
 * Render the sidebar name without the local build metadata.
 * @param props - Shared locale vocabulary.
 * @returns the product name as text.
 */
export function OfficialBrandName({ t }: PropsLocale<'common'>) {
  return <span className={css.name}>{t('brand.localBuild')}</span>
}
