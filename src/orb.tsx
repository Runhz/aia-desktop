import './bridge'
import './styles/tokens.css'
import { listen } from '@tauri-apps/api/event'
import { press } from './press'
document.body.innerHTML = `<style>
body{margin:0;display:grid;place-items:center;height:100vh;overflow:hidden;user-select:none}
.droplet-orb{width:48px;height:48px;box-sizing:border-box;border-radius:50%;display:grid;place-items:center;background:#FAF7F2;border:1px solid var(--border-strong);color:var(--accent);box-shadow:inset 0 2px 4px #fff6,var(--shadow-capsule);cursor:grab;touch-action:none}
[data-theme=dark] .droplet-orb{background:#1A1715}
@media (prefers-reduced-motion:no-preference) {
  :root:not([data-reduced-motion=true]) .droplet-orb {
    transition:transform 110ms ease-out, border-radius 160ms ease-out, box-shadow 180ms ease;
  }
  .droplet-orb.near{border-radius:50% 50% 43% 43%;box-shadow:0 4px 14px var(--accent-ring),var(--shadow-capsule)}
}
.droplet-orb:active{cursor:grabbing}
</style><div class="droplet-orb">
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true" >
      <path
        d="M11.2 3.2C11.7 8.1 14.9 11 20.1 11.6C14.9 12.2 11.7 15.1 11.2 20.8C10.7 15.1 7.5 12.2 2.5 11.6C7.5 11 10.7 8.1 11.2 3.2Z"
        fill="currentColor"
      />
      <path d="M6.6 17.4L17.1 6.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" opacity="0.88" />
      <circle cx="18.2" cy="5.8" r="2.2" fill="currentColor" opacity="0.72" />
    </svg></div>`
const orb = document.querySelector<HTMLElement>('.droplet-orb')!

orb.onpointerdown = (e) => press(e, orb, 0, 7, window.aiaOrb.open, (held) => window.aiaOrb.beginOrbDrag('orb', held))
orb.oncontextmenu = (e) => {
  e.preventDefault()
  void window.aiaOrb.menu()
}
function velocity(vx = 0, vy = 0, nearDock = false) {
  const stretch = Math.min(.11, Math.hypot(vx, vy) * .004)
  const x = nearDock ? 1.12 : 1 + stretch * (Math.abs(vx) > Math.abs(vy) ? 1 : -.5)
  const y = nearDock ? .89 : 1 + stretch * (Math.abs(vx) > Math.abs(vy) ? -.5 : 1)
  orb.style.transform = document.documentElement.dataset.reducedMotion === 'true' ||
    matchMedia('(prefers-reduced-motion: reduce)').matches ? 'none' : `scale(${x},${y})`
  orb.classList.toggle('near', nearDock)
}
void listen<{ vx: number; vy: number; nearDock: boolean }>('aia-orb:velocity', ({ payload: p }) =>
  velocity(p.vx, p.vy, p.nearDock),
)
void listen('aia-orb:drag-start', () => { document.body.classList.add('moving'); velocity() })
void listen('aia-orb:settle', () => {
  document.body.classList.remove('moving')
  velocity()
})
const theme = () =>
  window.aia
    .getConfig()
    .then(c => { document.documentElement.dataset.reducedMotion = String(c.reducedMotionOverride); return c })
    .then(
      (c) =>
        (document.documentElement.dataset.theme =
          c.theme === 'system' ? (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light') : c.theme),
    )
void theme().finally(() => window.aiaOrb.ready())
document.onvisibilitychange = () => {
  if (!document.hidden) void theme()
}
