import { createContext } from 'react'
import type { ChatViewSlotProps } from '../contract/slots.ts'

/** Optional capabilities supplied by the active conversation. */
export const PreviewContext = createContext<{
  covers?: ChatViewSlotProps['covers']
  prepareHtml: ChatViewSlotProps['prepareHtml']
  allowPrototype: ChatViewSlotProps['allowPrototype']
}>({ prepareHtml: undefined, allowPrototype: undefined })

/** Chat locale seat used for visual actions. */
export type Translate = ChatViewSlotProps['t']
