/** Generate Windows native admission from the shared CUA operation definitions. */
import { readFile, writeFile } from 'node:fs/promises'
import { z } from 'zod'
import { nativeProtocol } from '@deepseek-ai/dsh-cua/native-schema'

const path = new URL('protocol.schema.json', import.meta.url)
const content = nativeProtocol({ activate: z.object({ windowId: z.string().min(1).optional() }) }, [
  z.object({ method: z.literal('minimize'), params: z.object({ appHandle: z.string().min(1), windowId: z.string().min(1) }).strict() }).strict(),
  z.object({ method: z.literal('captureDisplay'), params: z.object({ appHandles: z.array(z.string().min(1)),
    display: z.string().min(1).optional() }).strict() }).strict(),
  z.object({ method: z.literal('localTarget'), params: z.object({
    action: z.enum(['open_folder', 'present_folder', 'open_file', 'find', 'open_url', 'resolve_browser', 'read_clipboard', 'write_clipboard']),
    location: z.enum(['desktop', 'documents', 'downloads', 'home']).optional(),
    name: z.string().min(1).optional(), path: z.string().min(1).optional(),
    url: z.string().min(1).optional(), app: z.enum(['Chrome', 'Edge']).optional(), handler: z.string().optional(),
    text: z.string().min(1).optional(), limit: z.number().int().positive().optional(),
    delay: z.number().int().positive(), attempts: z.number().int().positive(),
  }).strict() }).strict(),
  z.object({ method: z.literal('takeWindowActivity'), params: z.object({ readKey: z.string().regex(/^[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$/).optional() }).strict() }).strict(),
]).json
if (process.argv.includes('--check')) {
  if (await readFile(path, 'utf8') !== content) throw new Error('Stale Windows CUA native request schema')
} else await writeFile(path, content)
