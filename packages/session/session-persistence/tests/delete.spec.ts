/** Deletion default for backends that do not implement it. */

import { expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { SessionDeleteUnsupportedError, SessionPersistence } from '../src/index.ts'
import { meta } from './contract.ts'

class UndeletablePersistence extends SessionPersistence {
  create(): never { throw new Error('unused') }
  open(): never { throw new Error('unused') }
  flush(): never { throw new Error('unused') }
  stat(): never { throw new Error('unused') }
  list(): never { throw new Error('unused') }
}

it('refuses deletion unless the backend implements it', async () => {
  const ctx = new Context()
  const persistence = new UndeletablePersistence(ctx)
  const { id } = meta('kept')
  expect(persistence.supportsDelete).toBe(false)
  const failure = await persistence.delete(id).catch((error: unknown) => error)
  expect(failure).toBeInstanceOf(SessionDeleteUnsupportedError)
  expect(failure).toMatchObject({ sessionId: id })
  await ctx.fiber.dispose()
})
