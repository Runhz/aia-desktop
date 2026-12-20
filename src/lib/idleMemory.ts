// A focused window may still be idle. Use one deadline timer rather than a
// polling interval, and only contact the backend when the mode changes.
export function watchInactivity(delay: number, onIdle: () => boolean) {
  let timer: number | undefined
  let low = false
  let deadline = 0
  function setLow(next: boolean) {
    if (low === next) return
    low = next
    void window.aia.memoryMode(next).catch(() => {})
  }
  function check() {
    timer = undefined
    const remaining = deadline - performance.now()
    if (remaining > 0) {
      timer = window.setTimeout(check, Math.ceil(remaining))
      return
    }
    if (onIdle()) setLow(true)
  }
  function active() {
    setLow(false)
    deadline = performance.now() + delay
    if (timer === undefined) timer = window.setTimeout(check, delay)
  }
  const events = ['pointerdown', 'pointerup', 'keydown', 'input', 'compositionupdate', 'wheel', 'scroll', 'focus', 'drop']
  for (const name of events) window.addEventListener(name, active, { capture: true, passive: true })
  active()
  return () => {
    window.clearTimeout(timer)
    for (const name of events) window.removeEventListener(name, active, true)
    setLow(false)
  }
}
