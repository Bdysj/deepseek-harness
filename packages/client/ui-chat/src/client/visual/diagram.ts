/** Lazy, local Mermaid renderer. No frame markup is inserted into the host. */
declare const DSH_MERMAID_SCRIPT: string
const cache = new Map<string, string>()

/**
 * Render a diagram in a temporary opaque document.
 * @param source - diagram grammar.
 * @param signal - viewport lifetime.
 * @returns static SVG text.
 */
export function diagram(source: string, signal: AbortSignal): Promise<string> {
  const dark = document.body.hasAttribute('data-ds-dark-theme')
  const key = String(dark) + source
  const cached = cache.get(key)
  if (cached) return Promise.resolve(cached)
  signal.throwIfAborted()
  if (source.length > 20000 || /%%\{|^\s*---|^\s*click\s|<\s*(?:script|img|iframe)/imu.test(source)) throw new Error('Unsupported diagram')
  const script = DSH_MERMAID_SCRIPT.replace(/<\/script/giu, '<\\/script')
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe')
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(18)), byte => byte.toString(16).padStart(2, '0')).join('')
    frame.sandbox.add('allow-scripts')
    frame.style.cssText = 'position:fixed;left:-2000px;width:960px;height:600px;visibility:hidden;pointer-events:none'
    frame.setAttribute('aria-hidden', 'true')
    frame.tabIndex = -1
    const timer = window.setTimeout(stop, 12000)
    function clean() {
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      window.removeEventListener('message', receive)
      frame.remove()
    }
    function stop() {
      clean()
      reject(new Error('Diagram unavailable'))
    }
    function receive(event: MessageEvent<unknown>) {
      if (event.source !== frame.contentWindow || typeof event.data !== 'string' || !event.data.startsWith(nonce)) return
      const svg = event.data.slice(nonce.length)
      if (!svg.startsWith('<svg') || svg.length > 1200000) { stop(); return }
      clean()
      if (cache.size >= 8) cache.delete(cache.keys().next().value ?? '')
      cache.set(key, svg)
      resolve(svg)
    }
    signal.addEventListener('abort', stop, { once: true })
    window.addEventListener('message', receive)
    frame.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"><body>
<script nonce="${nonce}">${script}
</script><script nonce="${nonce}">
(async()=>{let result='';try{
mermaid.initialize({startOnLoad:false,securityLevel:'strict',theme:'${dark ? 'dark' : 'default'}',htmlLabels:false,flowchart:{htmlLabels:false},maxEdges:250,maxTextSize:20000});
result=(await mermaid.render('diagram',${JSON.stringify(source).replaceAll('<', '\\u003c')})).svg
const parsed=new DOMParser().parseFromString(result,'image/svg+xml').documentElement;
if(parsed.localName==='svg' && parsed.hasAttribute('viewBox')){
  const [,,w,h]=parsed.getAttribute('viewBox').trim().split(/[ ,]+/).map(Number);
  if(w>0 && h>0){
    parsed.style.removeProperty('max-width');
    parsed.setAttribute('width',String(w));
    parsed.setAttribute('height',String(h));
    parsed.setAttribute('preserveAspectRatio','xMidYMid meet');
    result=new XMLSerializer().serializeToString(parsed);
  }
}
}finally{parent.postMessage('${nonce}'+result,'*')}})()
</script>`
    document.body.append(frame)
  })
}
