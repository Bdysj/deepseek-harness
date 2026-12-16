/* Packaged splash document. Fragment changes signal readiness or dismissal only. */
(() => {
  const video = document.querySelector('video')
  const skip = document.querySelector('button')
  const params = new URLSearchParams(location.search)
  const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
  document.documentElement.dataset.theme = theme
  document.documentElement.lang = params.get('locale')
  skip.textContent = params.get('skip')
  const disclosure = params.get('disclosure')
  document.querySelector('.disclosure').textContent = disclosure
  document.title = `deepshit · ${disclosure}`

  const dismiss = () => { location.hash = 'dismiss' }
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  if (motion.matches) { dismiss(); return }
  motion.addEventListener('change', () => { if (motion.matches) dismiss() })
  skip.addEventListener('click', dismiss)
  video.addEventListener('ended', dismiss)
  video.addEventListener('error', dismiss)
  video.muted = true
  video.src = theme === 'dark' ? './deepshit-splash-dark.mp4' : './deepshit-splash-light.mp4'
  video.requestVideoFrameCallback(() => { if (location.hash !== '#dismiss') location.hash = 'ready' })
  void video.play().catch(dismiss)
})()
