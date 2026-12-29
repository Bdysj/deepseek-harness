import { readFileSync } from 'node:fs'
import { clientBundle } from '../tsdown.client.ts'

const mermaid = new URL(import.meta.resolve('mermaid/dist/mermaid.min.js'))
const bundle = clientBundle(import.meta.dirname, ['lib/types/index.js'], {
  clientBanner: file => file.endsWith('client.diagram.js')
    ? readFileSync(new URL('../LICENSE', mermaid), 'utf8').trim().split('\n').map(line => '// ' + line).join('\n')
    : undefined,
})

// The browser downloads this string only with the deferred diagram chunk.
// It runs inside a separate opaque document, never in the Chat renderer.
export default function chatBundle(options: Parameters<typeof bundle>[0]) {
  const configs = bundle(options)
  for (const config of configs) {
    if (config.platform === 'browser') {
      config.define = { ...config.define, DSH_MERMAID_SCRIPT: JSON.stringify(
        readFileSync(mermaid, 'utf8'),
      ) }
    }
  }
  return configs
}
