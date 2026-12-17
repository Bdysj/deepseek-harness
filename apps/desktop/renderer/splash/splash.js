/* Packaged splash document. Fragment changes signal readiness, natural completion, or dismissal only. */
(() => {
  const video = document.querySelector('video')
  const params = new URLSearchParams(location.search)
  const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
  document.documentElement.dataset.theme = theme
  document.documentElement.lang = params.get('locale') || 'en'
  const tagline = params.get('tagline') || 'Shit everything you want'
  const taglineEl = document.querySelector('.tagline')
  if (taglineEl) taglineEl.textContent = tagline
  document.title = `DeepShit Harness · ${tagline}`

  let settled = false
  const dismiss = () => {
    if (settled) return
    settled = true
    location.hash = 'dismiss'
  }
  const onEnded = () => {
    if (settled) return
    settled = true
    document.documentElement.classList.add('is-ending')
    location.hash = 'ended'
  }

  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  if (motion.matches) { dismiss(); return }
  motion.addEventListener('change', () => { if (motion.matches) dismiss() })
  video.addEventListener('ended', onEnded)
  video.addEventListener('error', dismiss)
  video.muted = true
  video.src = theme === 'dark' ? './deepshit-splash-dark.mp4' : './deepshit-splash-light.mp4'
  video.requestVideoFrameCallback(() => { if (!settled) location.hash = 'ready' })
  void video.play().catch(dismiss)
})()
