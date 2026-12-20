import './bridge'
import React from 'react'
import { createRoot } from 'react-dom/client'
import type { ScreenshotOverlayInit } from '@shared/types'
import './styles/tokens.css'
import './styles/base.css'
import './styles/motion.css'

interface CropRect {
  x: number
  y: number
  width: number
  height: number
}

function applyOverlayTheme(theme: ScreenshotOverlayInit['theme']) {
  const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
}

function ScreenshotOverlayApp() {
  const [init, setInit] = React.useState<ScreenshotOverlayInit | null>(null)
  const [dragStart, setDragStart] = React.useState<{ x: number; y: number } | null>(null)
  const [rect, setRect] = React.useState<CropRect | null>(null)
  const [locked, setLocked] = React.useState(false)

  React.useEffect(() => {
    return window.aiaCapture.onInit((payload) => {
      applyOverlayTheme(payload.theme)
      setInit(payload)
      setDragStart(null)
      setRect(null)
      setLocked(false)
    })
  }, [])

  const readyRect = rect && rect.width >= 8 && rect.height >= 8 ? rect : null

  const commit = React.useCallback(
    (action: 'ask' | 'translate') => {
      if (!readyRect) return
      void window.aiaCapture.commit({ action, rect: readyRect })
    },
    [readyRect]
  )

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        void window.aiaCapture.cancel()
        return
      }
      if (locked && readyRect) {
        if (e.key === '1') {
          e.preventDefault()
          commit('ask')
        } else if (e.key === '2') {
          e.preventDefault()
          commit('translate')
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [locked, readyRect, commit])

  if (!init) return null

  const vw = init.width || window.innerWidth
  const vh = init.height || window.innerHeight

  const pillWidthEst = 224
  const pillTop =
    readyRect && readyRect.y + readyRect.height + 56 > vh
      ? Math.max(12, readyRect.y - 50)
      : readyRect
        ? Math.min(vh - 54, readyRect.y + readyRect.height + 10)
        : 0
  const pillLeft = readyRect
    ? Math.max(12, Math.min(vw - pillWidthEst - 12, readyRect.x + readyRect.width / 2 - pillWidthEst / 2))
    : 0

  return (
    <div
      className="screenshot-overlay"
      onContextMenu={(e) => {
        e.preventDefault()
        void window.aiaCapture.cancel()
      }}
      onMouseDown={(e) => {
        if (e.button !== 0) return
        setLocked(false)
        setDragStart({ x: e.clientX, y: e.clientY })
        setRect({ x: e.clientX, y: e.clientY, width: 0, height: 0 })
      }}
      onMouseMove={(e) => {
        if (!dragStart) return
        const x = Math.min(dragStart.x, e.clientX)
        const y = Math.min(dragStart.y, e.clientY)
        const width = Math.abs(e.clientX - dragStart.x)
        const height = Math.abs(e.clientY - dragStart.y)
        setRect({ x, y, width, height })
      }}
      onMouseUp={() => {
        if (!dragStart) return
        setDragStart(null)
        if (rect && rect.width >= 8 && rect.height >= 8) {
          setLocked(true)
        } else {
          setRect(null)
          setLocked(false)
        }
      }}
    >
      <img className="screenshot-bg" src={init.dataUrl} alt="" draggable={false} />

      {!readyRect ? (
        <div className="screenshot-scrim-full" />
      ) : (
        <>
          <div className="screenshot-scrim" style={{ top: 0, left: 0, right: 0, height: readyRect.y }} />
          <div
            className="screenshot-scrim"
            style={{ top: readyRect.y, left: 0, width: readyRect.x, height: readyRect.height }}
          />
          <div
            className="screenshot-scrim"
            style={{
              top: readyRect.y,
              left: readyRect.x + readyRect.width,
              right: 0,
              height: readyRect.height
            }}
          />
          <div
            className="screenshot-scrim"
            style={{ top: readyRect.y + readyRect.height, left: 0, right: 0, bottom: 0 }}
          />
          <div
            className="screenshot-box"
            style={{
              left: readyRect.x,
              top: readyRect.y,
              width: readyRect.width,
              height: readyRect.height
            }}
          >
            <span className={`screenshot-size-badge ${readyRect.y < 30 ? 'is-inside' : ''}`}>
              {Math.round(readyRect.width)} × {Math.round(readyRect.height)}
            </span>
          </div>
        </>
      )}

      {!locked && <div className="screenshot-hint">拖拽框选区域 · 右键或 Esc 取消</div>}

      {locked && readyRect && (
        <div
          className="screenshot-pill-anchor"
          style={{ left: pillLeft, top: pillTop }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="selection-pill-bar" role="menu" aria-label="截图操作">
            <button type="button" className="selection-pill-action" onClick={() => commit('ask')}>
              <span className="selection-pill-kbd">1</span>
              <span>截图提问</span>
            </button>
            <button type="button" className="selection-pill-action" onClick={() => commit('translate')}>
              <span className="selection-pill-kbd">2</span>
              <span>截图翻译</span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<ScreenshotOverlayApp />)
