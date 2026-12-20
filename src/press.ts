export function press(e: PointerEvent, el: HTMLElement, ms: number, px: number, click: () => void, drag: (held: boolean) => void) {
  if (e.button !== 0 || !e.isPrimary) return
  e.preventDefault()
  el.setPointerCapture(e.pointerId)
  el.classList.add('is-press-charging')
  const timer = ms > 0 ? setTimeout(() => finish(() => drag(true)), ms) : undefined
  const moved = (v: PointerEvent) => Math.hypot(v.screenX - e.screenX, v.screenY - e.screenY) >= px
  const move = (v: PointerEvent) => {
    if ((v.buttons & 1) && moved(v)) finish(() => drag(false))
  }
  const up = (v: PointerEvent) => finish(moved(v) ? () => drag(false) : click)
  const cancel = () => finish(() => {})
  function finish(action: () => void) {
    clearTimeout(timer)
    el.classList.remove('is-press-charging')
    el.removeEventListener('pointermove', move)
    el.removeEventListener('pointerup', up)
    el.removeEventListener('lostpointercapture', cancel)
    el.removeEventListener('pointercancel', cancel)
    window.removeEventListener('blur', cancel)
    action()
  }
  el.addEventListener('pointermove', move)
  el.addEventListener('pointerup', up)
  el.addEventListener('lostpointercapture', cancel)
  el.addEventListener('pointercancel', cancel)
  window.addEventListener('blur', cancel)
}
